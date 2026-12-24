// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";

contract DisputeTest is BaseTest {
    // ------------------------------------------------------------------
    // reportProblem
    // ------------------------------------------------------------------

    function test_reportProblem_success_bySender_atReadyForPickup() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        bytes32 reason = keccak256("damaged");
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_PROBLEM_REPORTED,
            coop1,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId), reason)
        );
        vm.prank(coop1);
        t.reportProblem(orderId, reason);

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Disputed));
        assertEq(uint8(order.previousState), uint8(Traceability.OrderState.ReadyForPickup));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Blocked));
    }

    function test_reportProblem_success_byTransporter_atInTransit() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("accident"));

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Disputed));
        assertEq(uint8(order.previousState), uint8(Traceability.OrderState.InTransit));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Blocked));
    }

    function test_reportProblem_success_byBuyer_atAwaitingReception() public {
        (uint256 orderId, uint256 cartonId) = _orderAwaitingReception();
        vm.prank(seller);
        t.reportProblem(orderId, keccak256("missing"));

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Disputed));
        assertEq(
            uint8(order.previousState),
            uint8(Traceability.OrderState.AwaitingReception)
        );
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Blocked));
    }

    function test_reportProblem_success_bySellerSender() public {
        (uint256 cartonId, ) = _cartonOwnedBySeller(seller, 2);
        uint256 orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(seller);
        t.releaseToTransporter(orderId);

        vm.prank(seller);
        t.reportProblem(orderId, keccak256("problem"));
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Disputed));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Blocked));
    }

    function test_reportProblem_revertsForNonParty() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        address[4] memory callers = [seller2, visitor, coop2, transporter2];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.NotOrderParty.selector,
                    orderId,
                    callers[i]
                )
            );
            t.reportProblem(orderId, keccak256("problem"));
        }
    }

    function test_reportProblem_revertsWhenCallerRemoved() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderParty.selector, orderId, coop1)
        );
        t.reportProblem(orderId, keccak256("problem"));
    }

    function test_reportProblem_revertsInRequestedState() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Requested
            )
        );
        t.reportProblem(orderId, keccak256("problem"));
    }

    function test_reportProblem_revertsInAcceptedState() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Accepted
            )
        );
        t.reportProblem(orderId, keccak256("problem"));
    }

    function test_reportProblem_revertsInCompletedState() public {
        (uint256 orderId, ) = _orderCompleted();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Completed
            )
        );
        t.reportProblem(orderId, keccak256("problem"));
    }

    function test_reportProblem_revertsWhenAlreadyDisputed() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Disputed
            )
        );
        t.reportProblem(orderId, keccak256("again"));
    }

    function test_reportProblem_revertsInCancelledState() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(transporter);
        t.declineTransport(orderId);

        // cartons are InStock again, order is Cancelled
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Cancelled
            )
        );
        t.reportProblem(orderId, keccak256("problem"));
    }

    function test_reportProblem_revertsForUnknownOrder() public {
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.reportProblem(99, keccak256("problem"));
    }

    // ------------------------------------------------------------------
    // resolveProblem
    // ------------------------------------------------------------------

    function test_resolveProblem_resume_restoresReadyForPickup() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(coop1);
        t.reportProblem(orderId, keccak256("problem"));
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_PROBLEM_RESOLVED,
            coop1,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId), true)
        );
        vm.prank(coop1);
        t.resolveProblem(orderId, true);

        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.ReadyForPickup)
        );
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Reserved));

        // the flow continues normally
        vm.prank(transporter);
        t.confirmPickup(orderId);
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.InTransit));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));
    }

    function test_resolveProblem_resume_restoresInTransit() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(coop1);
        t.resolveProblem(orderId, true);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.InTransit));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));

        // the flow continues normally
        vm.prank(transporter);
        t.addStep(orderId, "Reprise", "Agadir");
        vm.prank(transporter);
        t.confirmDelivery(orderId);
        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.AwaitingReception)
        );
    }

    function test_resolveProblem_resume_restoresAwaitingReception() public {
        (uint256 orderId, uint256 cartonId) = _orderAwaitingReception();
        vm.prank(seller);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(coop1);
        t.resolveProblem(orderId, true);

        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.AwaitingReception)
        );
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));

        // the flow continues normally
        vm.prank(seller);
        t.confirmReception(orderId);
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Completed));
        assertEq(t.getCarton(cartonId).owner, seller);
        assertTrue(t.getCarton(cartonId).activated);
    }

    function test_resolveProblem_cancel_cancelsOrderAndCartons() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(coop1);
        t.resolveProblem(orderId, false);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
        assertFalse(t.getCarton(cartonId).activated);
        // nothing is deleted
        assertEq(t.getCartonUnits(cartonId).length, 3);
    }

    function test_resolveProblem_cancel_emitsEventWithFalse() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(coop1);
        t.reportProblem(orderId, keccak256("problem"));

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_PROBLEM_RESOLVED,
            coop1,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId), false)
        );
        vm.prank(coop1);
        t.resolveProblem(orderId, false);
    }

    function test_resolveProblem_revertsForNonOriginCooperative() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));

        // other cooperative passes the role check, fails origin check
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOriginCooperative.selector,
                orderId,
                coop2
            )
        );
        t.resolveProblem(orderId, true);

        // non-cooperative callers fail the role check
        address[3] memory callers = [seller, transporter, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Cooperative
                )
            );
            t.resolveProblem(orderId, true);
        }
    }

    function test_resolveProblem_revertsWhenBuyerWasSenderSeller() public {
        // seller sender owns cartons; origin cooperative is still coop1
        (uint256 cartonId, ) = _cartonOwnedBySeller(seller, 2);
        uint256 orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(seller);
        t.releaseToTransporter(orderId);
        vm.prank(seller);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                seller,
                Traceability.Role.Cooperative
            )
        );
        t.resolveProblem(orderId, true);

        // origin cooperative can resolve it
        vm.prank(coop1);
        t.resolveProblem(orderId, true);
        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.ReadyForPickup)
        );
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Reserved));
    }

    function test_resolveProblem_revertsWhenOriginCooperativeRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Cooperative
            )
        );
        t.resolveProblem(orderId, true);
    }

    function test_resolveProblem_revertsWhenNotDisputed() public {
        (uint256 readyId, ) = _orderReadyForPickup();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                readyId,
                Traceability.OrderState.ReadyForPickup
            )
        );
        t.resolveProblem(readyId, true);

        // resolving twice fails the second time
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));
        vm.prank(coop1);
        t.resolveProblem(orderId, true);
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.InTransit
            )
        );
        t.resolveProblem(orderId, true);
    }

    function test_resolveProblem_revertsForUnknownOrder() public {
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.resolveProblem(99, true);
    }
}

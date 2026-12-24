// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract ForceCancelTest is BaseTest {
    // ------------------------------------------------------------------
    // forceCancelOrder — success
    // ------------------------------------------------------------------

    function test_forceCancel_success_requested_buyerRemoved() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(admin);
        t.removeActor(seller);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_FORCE_CANCELLED,
            admin,
            uint64(block.timestamp),
            abi.encode(new uint256[](0), false)
        );
        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
    }

    function test_forceCancel_success_requested_senderRemoved() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
    }

    function test_forceCancel_success_requested_transporterRemoved() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
    }

    function test_forceCancel_success_accepted_cartonsReturnInStock() public {
        (uint256 orderId, uint256 cartonId) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(seller);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_FORCE_CANCELLED,
            admin,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId), false)
        );
        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_forceCancel_success_readyForPickup_cartonsReturnInStock() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_forceCancel_success_accepted_originRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_forceCancel_success_readyForPickup_originRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_forceCancel_success_inTransit_cartonsCancelled() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
    }

    function test_forceCancel_success_awaitingReception_cartonsCancelled() public {
        (uint256 orderId, uint256 cartonId) = _orderAwaitingReception();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
    }

    function test_forceCancel_success_disputed_previousInTransit_originRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
    }

    /// @dev Disputed order whose previous state was ReadyForPickup: cartons go Cancelled,
    ///      not back to InStock, even though the dispute happened before pickup.
    function test_forceCancel_success_disputed_previousReadyForPickup_cartonsCancelled()
        public
    {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(coop1);
        t.reportProblem(orderId, keccak256("problem"));
        assertEq(
            uint8(t.getOrder(orderId).previousState),
            uint8(Traceability.OrderState.ReadyForPickup)
        );
        vm.prank(admin);
        t.removeActor(transporter);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_FORCE_CANCELLED,
            admin,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId), true)
        );
        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
        // nothing is deleted
        assertEq(t.getCartonUnits(cartonId).length, 3);
    }

    function test_forceCancel_success_disputed_previousReadyForPickup_originRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(seller);
        t.reportProblem(orderId, keccak256("problem"));
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
    }

    function test_forceCancel_success_sellerSenderRemoved() public {
        (uint256 cartonId, ) = _cartonOwnedBySeller(seller, 2);
        uint256 orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(seller);
        t.releaseToTransporter(orderId);
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(admin);
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    // ------------------------------------------------------------------
    // forceCancelOrder — wrong caller
    // ------------------------------------------------------------------

    function test_forceCancel_revertsForNonAdmin() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(transporter);

        address[4] memory callers = [coop1, seller, transporter, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Ownable.OwnableUnauthorizedAccount.selector,
                    callers[i]
                )
            );
            t.forceCancelOrder(orderId);
        }

        // order is unchanged after the refused calls
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.InTransit));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));
    }

    function test_forceCancel_revertsForUnknownOrder() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.forceCancelOrder(99);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 0));
        t.forceCancelOrder(0);
    }

    // ------------------------------------------------------------------
    // forceCancelOrder — wrong state
    // ------------------------------------------------------------------

    function test_forceCancel_revertsWhenCompleted() public {
        (uint256 orderId, ) = _orderCompleted();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Completed
            )
        );
        t.forceCancelOrder(orderId);
    }

    function test_forceCancel_revertsWhenRejected() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(coop1);
        t.rejectOrder(orderId);
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Rejected
            )
        );
        t.forceCancelOrder(orderId);
    }

    function test_forceCancel_revertsWhenCancelled() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(seller);
        t.cancelOrder(orderId);
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.Cancelled
            )
        );
        t.forceCancelOrder(orderId);
    }

    function test_forceCancel_revertsWhenDeclinedTransport() public {
        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(transporter);
        t.declineTransport(acceptedId);
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Cancelled
            )
        );
        t.forceCancelOrder(acceptedId);
    }

    // ------------------------------------------------------------------
    // forceCancelOrder — no removed party
    // ------------------------------------------------------------------

    function test_forceCancel_revertsWhenNoPartyRemoved() public {
        (uint256 requestedId, ) = _orderRequested();
        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NoRemovedParty.selector, requestedId)
        );
        t.forceCancelOrder(requestedId);

        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NoRemovedParty.selector, acceptedId)
        );
        t.forceCancelOrder(acceptedId);

        (uint256 inTransitId, ) = _orderInTransit();
        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NoRemovedParty.selector, inTransitId)
        );
        t.forceCancelOrder(inTransitId);
    }

    function test_forceCancel_revertsWhenOnlyOriginRemovedAndNoCartonsAssigned() public {
        // Seller sender owns a coop1 carton. Requested order: no cartons assigned yet.
        (uint256 cartonId, ) = _cartonOwnedBySeller(seller, 2);
        uint256 orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(admin);
        t.removeActor(coop1);

        // Origin cooperative is removed, but no cartons are assigned and no party is removed
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(Traceability.NoRemovedParty.selector, orderId));
        t.forceCancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Requested));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_forceCancel_revertsWhenUnrelatedWalletRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(seller2);
        vm.prank(admin);
        t.removeActor(coop2);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(Traceability.NoRemovedParty.selector, orderId));
        t.forceCancelOrder(orderId);
    }
}

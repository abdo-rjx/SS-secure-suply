// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";

contract OrderTest is BaseTest {
    // ------------------------------------------------------------------
    // createOrder
    // ------------------------------------------------------------------

    function test_createOrder_success_withCooperativeSender() public {
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            1,
            0,
            ACTION_ORDER_CREATED,
            seller,
            uint64(block.timestamp),
            abi.encode(coop1, transporter, uint8(3))
        );
        vm.prank(seller);
        uint256 orderId = t.createOrder(coop1, transporter, 3);

        assertEq(orderId, 1);
        assertEq(t.orderCount(), 1);

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(order.id, 1);
        assertEq(order.sender, coop1);
        assertEq(order.transporter, transporter);
        assertEq(order.buyer, seller);
        assertEq(order.origin, address(0));
        assertEq(order.quantity, 3);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Requested));
        assertEq(order.cartonIds.length, 0);
    }

    function test_createOrder_success_withSellerSender() public {
        uint256 orderId = _createOrder(seller2, seller, transporter, 2);
        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(order.sender, seller);
        assertEq(order.buyer, seller2);
        assertEq(order.quantity, 2);
    }

    function test_createOrder_success_quantityBounds() public {
        uint256 one = _createOrder(seller, coop1, transporter, 1);
        uint256 ten = _createOrder(seller, coop2, transporter2, 10);
        assertEq(t.getOrder(one).quantity, 1);
        assertEq(t.getOrder(ten).quantity, 10);
    }

    function test_createOrder_revertsForNonSellerCaller() public {
        address[3] memory callers = [coop1, transporter, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Seller
                )
            );
            t.createOrder(coop1, transporter, 1);
        }
    }

    function test_createOrder_revertsWhenSenderNotApproved() public {
        // visitor has no role
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, visitor));
        t.createOrder(visitor, transporter, 1);

        // a transporter cannot be the sender
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidSender.selector, transporter)
        );
        t.createOrder(transporter, transporter2, 1);

        // zero address
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, address(0)));
        t.createOrder(address(0), transporter, 1);

        // removed seller cannot be the sender
        vm.prank(admin);
        t.removeActor(seller3);
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, seller3));
        t.createOrder(seller3, transporter, 1);
    }

    function test_createOrder_revertsWhenTransporterNotApproved() public {
        address[3] memory bad = [visitor, coop1, seller2];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(seller);
            vm.expectRevert(
                abi.encodeWithSelector(Traceability.InvalidTransporter.selector, bad[i])
            );
            t.createOrder(coop1, bad[i], 1);
        }

        vm.prank(admin);
        t.removeActor(transporter2);
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidTransporter.selector, transporter2)
        );
        t.createOrder(coop1, transporter2, 1);
    }

    function test_createOrder_revertsWhenBuyerIsSender() public {
        vm.prank(seller);
        vm.expectRevert(Traceability.BuyerIsSender.selector);
        t.createOrder(seller, transporter, 1);
    }

    function test_createOrder_revertsForInvalidQuantity() public {
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidQuantity.selector, 0));
        t.createOrder(coop1, transporter, 0);

        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidQuantity.selector, 11));
        t.createOrder(coop1, transporter, 11);
    }

    // ------------------------------------------------------------------
    // cancelOrder
    // ------------------------------------------------------------------

    function test_cancelOrder_success() public {
        (uint256 orderId, ) = _orderRequested();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_CANCELLED,
            seller,
            uint64(block.timestamp),
            ""
        );
        vm.prank(seller);
        t.cancelOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
    }

    function test_cancelOrder_revertsForNonBuyer() public {
        (uint256 orderId, ) = _orderRequested();

        // other sellers pass the role check, then fail the buyer check
        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderBuyer.selector, orderId, seller2)
        );
        t.cancelOrder(orderId);

        vm.prank(visitor);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                visitor,
                Traceability.Role.Seller
            )
        );
        t.cancelOrder(orderId);

        // sender and transporter are not sellers
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Seller
            )
        );
        t.cancelOrder(orderId);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Seller
            )
        );
        t.cancelOrder(orderId);
    }

    function test_cancelOrder_revertsInWrongState() public {
        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Accepted
            )
        );
        t.cancelOrder(acceptedId);

        (uint256 requestedId, ) = _orderRequested();
        vm.prank(seller);
        t.cancelOrder(requestedId);
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                requestedId,
                Traceability.OrderState.Cancelled
            )
        );
        t.cancelOrder(requestedId);
    }

    function test_cancelOrder_revertsForUnknownOrder() public {
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.cancelOrder(99);
    }

    // ------------------------------------------------------------------
    // rejectOrder
    // ------------------------------------------------------------------

    function test_rejectOrder_success() public {
        (uint256 orderId, ) = _orderRequested();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_REJECTED,
            coop1,
            uint64(block.timestamp),
            ""
        );
        vm.prank(coop1);
        t.rejectOrder(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Rejected));
    }

    function test_rejectOrder_revertsForNonSender() public {
        (uint256 orderId, ) = _orderRequested();
        address[4] memory callers = [seller, transporter, seller2, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.NotOrderSender.selector,
                    orderId,
                    callers[i]
                )
            );
            t.rejectOrder(orderId);
        }

        // another cooperative is not the sender either
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderSender.selector, orderId, coop2)
        );
        t.rejectOrder(orderId);
    }

    function test_rejectOrder_revertsWhenSenderRemoved() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.rejectOrder(orderId);
    }

    function test_rejectOrder_revertsInWrongState() public {
        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Accepted
            )
        );
        t.rejectOrder(acceptedId);

        (uint256 requestedId, ) = _orderRequested();
        vm.prank(coop1);
        t.rejectOrder(requestedId);
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                requestedId,
                Traceability.OrderState.Rejected
            )
        );
        t.rejectOrder(requestedId);
    }

    function test_rejectOrder_revertsForUnknownOrder() public {
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.rejectOrder(99);
    }

    // ------------------------------------------------------------------
    // acceptOrder
    // ------------------------------------------------------------------

    function test_acceptOrder_success() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        uint256[] memory ids = _ids(cartonId);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_ACCEPTED,
            coop1,
            uint64(block.timestamp),
            abi.encode(ids, coop1)
        );
        vm.prank(coop1);
        t.acceptOrder(orderId, ids);

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Accepted));
        assertEq(order.origin, coop1);
        assertEq(t.getOrderCartons(orderId).length, 1);
        assertEq(t.getOrderCartons(orderId)[0], cartonId);
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Reserved));
    }

    function test_acceptOrder_success_multipleCartons() public {
        (uint256 c1, ) = _createCarton(coop1, 2);
        (uint256 c2, ) = _createCarton(coop1, 2);
        uint256 orderId = _createOrder(seller, coop1, transporter, 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = c1;
        ids[1] = c2;

        vm.prank(coop1);
        t.acceptOrder(orderId, ids);

        assertEq(uint8(t.getCarton(c1).state), uint8(Traceability.CartonState.Reserved));
        assertEq(uint8(t.getCarton(c2).state), uint8(Traceability.CartonState.Reserved));
        assertEq(t.getOrderCartons(orderId).length, 2);
        assertEq(t.getOrder(orderId).origin, coop1);
    }

    function test_acceptOrder_success_sellerSender() public {
        (uint256 cartonId, ) = _cartonOwnedBySeller(seller, 2);
        uint256 orderId = _createOrder(seller2, seller, transporter, 1);

        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Accepted));
        assertEq(order.origin, coop1);
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Reserved));
    }

    function test_acceptOrder_revertsForNonSender() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        address[4] memory callers = [seller, transporter, seller2, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.NotOrderSender.selector,
                    orderId,
                    callers[i]
                )
            );
            t.acceptOrder(orderId, _ids(cartonId));
        }

        (uint256 otherCarton, ) = _createCarton(coop2, 1);
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderSender.selector, orderId, coop2)
        );
        t.acceptOrder(orderId, _ids(otherCarton));
    }

    function test_acceptOrder_revertsWhenSenderRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.acceptOrder(orderId, _ids(cartonId));
    }

    function test_acceptOrder_revertsWhenBuyerRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidBuyer.selector, seller));
        t.acceptOrder(orderId, _ids(cartonId));
    }

    function test_acceptOrder_revertsWhenTransporterRemoved() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidTransporter.selector, transporter)
        );
        t.acceptOrder(orderId, _ids(cartonId));
    }

    function test_acceptOrder_revertsInWrongState() public {
        (uint256 acceptedId, uint256 cartonId) = _orderAccepted();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Accepted
            )
        );
        t.acceptOrder(acceptedId, _ids(cartonId));

        (uint256 rejectedId, uint256 carton2) = _orderRequested();
        vm.prank(coop1);
        t.rejectOrder(rejectedId);
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                rejectedId,
                Traceability.OrderState.Rejected
            )
        );
        t.acceptOrder(rejectedId, _ids(carton2));

        (uint256 cancelledId, uint256 carton3) = _orderRequested();
        vm.prank(seller);
        t.cancelOrder(cancelledId);
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                cancelledId,
                Traceability.OrderState.Cancelled
            )
        );
        t.acceptOrder(cancelledId, _ids(carton3));
    }

    function test_acceptOrder_revertsForWrongCartonCount() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.WrongCartonCount.selector, 1, 0)
        );
        t.acceptOrder(orderId, new uint256[](0));

        (uint256 c1, ) = _createCarton(coop1, 1);
        (uint256 c2, ) = _createCarton(coop1, 1);
        uint256 order2 = _createOrder(seller, coop1, transporter, 1);
        uint256[] memory two = new uint256[](2);
        two[0] = cartonId;
        two[1] = c1;
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.WrongCartonCount.selector, 1, 2)
        );
        t.acceptOrder(order2, two);

        uint256 order3 = _createOrder(seller, coop1, transporter, 2);
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.WrongCartonCount.selector, 2, 1)
        );
        t.acceptOrder(order3, _ids(c2));
    }

    function test_acceptOrder_revertsWhenCartonNotOwnedBySender() public {
        (uint256 orderId, ) = _orderRequested();
        (uint256 otherCarton, ) = _createCarton(coop2, 1);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotOwned.selector, otherCarton, coop1)
        );
        t.acceptOrder(orderId, _ids(otherCarton));
    }

    function test_acceptOrder_revertsWhenCartonsFromDifferentOrigins() public {
        // a seller owns one carton from coop1 and one carton from coop2
        (uint256 c1, ) = _cartonOwnedBySeller(seller, 1);
        (uint256 c2, ) = _cartonOwnedBySellerFrom(coop2, seller, 1);
        uint256 orderId = _createOrder(seller2, seller, transporter, 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = c1;
        ids[1] = c2;

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonsDifferentOrigin.selector, c2)
        );
        t.acceptOrder(orderId, ids);
    }

    function test_acceptOrder_revertsWhenCartonNotInStock() public {
        // carton already reserved by another order
        (uint256 orderId, uint256 cartonId) = _orderAccepted();
        uint256 order2 = _createOrder(seller2, coop1, transporter, 1);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Reserved
            )
        );
        t.acceptOrder(order2, _ids(cartonId));
        // the first order is untouched
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Accepted));

        // carton blocked by a dispute
        (uint256 order3, uint256 blockedCarton) = _orderReadyForPickup();
        vm.prank(coop1);
        t.reportProblem(order3, keccak256("problem"));
        uint256 order4 = _createOrder(seller2, coop1, transporter, 1);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                blockedCarton,
                Traceability.CartonState.Blocked
            )
        );
        t.acceptOrder(order4, _ids(blockedCarton));
    }

    function test_acceptOrder_revertsForDuplicateCartonIds() public {
        (uint256 cartonId, ) = _createCarton(coop1, 1);
        uint256 orderId = _createOrder(seller, coop1, transporter, 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = cartonId;
        ids[1] = cartonId;

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Reserved
            )
        );
        t.acceptOrder(orderId, ids);
    }

    function test_acceptOrder_revertsForUnknownCarton() public {
        (uint256 orderId, ) = _orderRequested();
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 99));
        t.acceptOrder(orderId, _ids(99));
    }

    // ------------------------------------------------------------------
    // releaseToTransporter
    // ------------------------------------------------------------------

    function test_releaseToTransporter_success() public {
        (uint256 orderId, uint256 cartonId) = _orderAccepted();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_READY_FOR_PICKUP,
            coop1,
            uint64(block.timestamp),
            ""
        );
        vm.prank(coop1);
        t.releaseToTransporter(orderId);

        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.ReadyForPickup)
        );
        // cartons stay Reserved until pickup
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Reserved));
    }

    function test_releaseToTransporter_revertsForNonSender() public {
        (uint256 orderId, ) = _orderAccepted();
        address[4] memory callers = [seller, transporter, seller2, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.NotOrderSender.selector,
                    orderId,
                    callers[i]
                )
            );
            t.releaseToTransporter(orderId);
        }
    }

    function test_releaseToTransporter_revertsWhenSenderRemoved() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.releaseToTransporter(orderId);
    }

    function test_releaseToTransporter_revertsWhenBuyerRemoved() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidBuyer.selector, seller));
        t.releaseToTransporter(orderId);
    }

    function test_releaseToTransporter_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidTransporter.selector, transporter)
        );
        t.releaseToTransporter(orderId);
    }

    function test_releaseToTransporter_revertsInWrongState() public {
        (uint256 requestedId, ) = _orderRequested();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                requestedId,
                Traceability.OrderState.Requested
            )
        );
        t.releaseToTransporter(requestedId);

        (uint256 readyId, ) = _orderReadyForPickup();
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                readyId,
                Traceability.OrderState.ReadyForPickup
            )
        );
        t.releaseToTransporter(readyId);
    }

    function test_releaseToTransporter_revertsForUnknownOrder() public {
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.releaseToTransporter(99);
    }

    // ------------------------------------------------------------------
    // declineTransport
    // ------------------------------------------------------------------

    function test_declineTransport_success_fromAccepted() public {
        (uint256 orderId, uint256 cartonId) = _orderAccepted();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_TRANSPORT_DECLINED,
            transporter,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId))
        );
        vm.prank(transporter);
        t.declineTransport(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_declineTransport_success_fromReadyForPickup() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(transporter);
        t.declineTransport(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Cancelled));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InStock));
    }

    function test_declineTransport_revertsForNonTransporter() public {
        (uint256 orderId, ) = _orderAccepted();
        address[3] memory callers = [coop1, seller, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Transporter
                )
            );
            t.declineTransport(orderId);
        }
    }

    function test_declineTransport_revertsForOtherTransporter() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(transporter2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOrderTransporter.selector,
                orderId,
                transporter2
            )
        );
        t.declineTransport(orderId);
    }

    function test_declineTransport_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderAccepted();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Transporter
            )
        );
        t.declineTransport(orderId);
    }

    function test_declineTransport_revertsInWrongState() public {
        (uint256 requestedId, ) = _orderRequested();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                requestedId,
                Traceability.OrderState.Requested
            )
        );
        t.declineTransport(requestedId);

        (uint256 inTransitId, ) = _orderInTransit();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                inTransitId,
                Traceability.OrderState.InTransit
            )
        );
        t.declineTransport(inTransitId);

        (uint256 completedId, ) = _orderCompleted();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                completedId,
                Traceability.OrderState.Completed
            )
        );
        t.declineTransport(completedId);
    }

    function test_declineTransport_revertsForUnknownOrder() public {
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.declineTransport(99);
    }

    // ------------------------------------------------------------------
    // confirmPickup
    // ------------------------------------------------------------------

    function test_confirmPickup_success() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_PICKED_UP,
            transporter,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId))
        );
        vm.prank(transporter);
        t.confirmPickup(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.InTransit));
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));
    }

    function test_confirmPickup_revertsForNonTransporter() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        address[3] memory nonTransporter = [coop1, seller, visitor];
        for (uint256 i; i < nonTransporter.length; ++i) {
            vm.prank(nonTransporter[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    nonTransporter[i],
                    Traceability.Role.Transporter
                )
            );
            t.confirmPickup(orderId);
        }

        vm.prank(transporter2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOrderTransporter.selector,
                orderId,
                transporter2
            )
        );
        t.confirmPickup(orderId);
    }

    function test_confirmPickup_revertsWhenSenderRemoved() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.confirmPickup(orderId);
    }

    function test_confirmPickup_revertsWhenBuyerRemoved() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidBuyer.selector, seller));
        t.confirmPickup(orderId);
    }

    function test_confirmPickup_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderReadyForPickup();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Transporter
            )
        );
        t.confirmPickup(orderId);
    }

    function test_confirmPickup_revertsInWrongState() public {
        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Accepted
            )
        );
        t.confirmPickup(acceptedId);

        (uint256 inTransitId, ) = _orderInTransit();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                inTransitId,
                Traceability.OrderState.InTransit
            )
        );
        t.confirmPickup(inTransitId);
    }

    function test_confirmPickup_revertsForUnknownOrder() public {
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.confirmPickup(99);
    }

    // ------------------------------------------------------------------
    // addStep
    // ------------------------------------------------------------------

    function test_addStep_success() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_STEP_ADDED,
            transporter,
            uint64(block.timestamp),
            abi.encode("Checkpoint", "Casablanca")
        );
        vm.prank(transporter);
        t.addStep(orderId, "Checkpoint", "Casablanca");
    }

    function test_addStep_success_placeOf64Bytes() public {
        (uint256 orderId, ) = _orderInTransit();
        string memory place = new string(64);
        vm.prank(transporter);
        t.addStep(orderId, "Depart", place);
    }

    function test_addStep_success_multipleSteps() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(transporter);
        t.addStep(orderId, "Depart", "Agadir");
        vm.prank(transporter);
        t.addStep(orderId, "Arrivee", "Rabat");
    }

    function test_addStep_revertsForNonTransporter() public {
        (uint256 orderId, ) = _orderInTransit();
        address[3] memory callers = [coop1, seller, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Transporter
                )
            );
            t.addStep(orderId, "Depart", "Agadir");
        }

        vm.prank(transporter2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOrderTransporter.selector,
                orderId,
                transporter2
            )
        );
        t.addStep(orderId, "Depart", "Agadir");
    }

    function test_addStep_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Transporter
            )
        );
        t.addStep(orderId, "Depart", "Agadir");
    }

    function test_addStep_revertsWhenPlaceTooLong() public {
        (uint256 orderId, ) = _orderInTransit();
        string memory place = new string(65);
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.PlaceTooLong.selector, 65));
        t.addStep(orderId, "Depart", place);
    }

    function test_addStep_revertsWhenStepTypeTooLong() public {
        (uint256 orderId, ) = _orderInTransit();
        string memory stepType = new string(65);
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.StepTypeTooLong.selector, 65));
        t.addStep(orderId, stepType, "Agadir");
    }

    function test_addStep_success_stepTypeOf64Bytes() public {
        (uint256 orderId, ) = _orderInTransit();
        string memory stepType = new string(64);
        vm.prank(transporter);
        t.addStep(orderId, stepType, "Agadir");
    }

    function test_addStep_revertsInWrongState() public {
        (uint256 requestedId, ) = _orderRequested();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                requestedId,
                Traceability.OrderState.Requested
            )
        );
        t.addStep(requestedId, "Depart", "Agadir");

        (uint256 acceptedId, ) = _orderAccepted();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                acceptedId,
                Traceability.OrderState.Accepted
            )
        );
        t.addStep(acceptedId, "Depart", "Agadir");

        (uint256 readyId, ) = _orderReadyForPickup();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                readyId,
                Traceability.OrderState.ReadyForPickup
            )
        );
        t.addStep(readyId, "Depart", "Agadir");

        (uint256 awaitingId, ) = _orderAwaitingReception();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                awaitingId,
                Traceability.OrderState.AwaitingReception
            )
        );
        t.addStep(awaitingId, "Depart", "Agadir");

        (uint256 completedId, ) = _orderCompleted();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                completedId,
                Traceability.OrderState.Completed
            )
        );
        t.addStep(completedId, "Depart", "Agadir");
    }

    function test_addStep_revertsForUnknownOrder() public {
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.addStep(99, "Depart", "Agadir");
    }

    // ------------------------------------------------------------------
    // confirmDelivery
    // ------------------------------------------------------------------

    function test_confirmDelivery_success() public {
        (uint256 orderId, uint256 cartonId) = _orderInTransit();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_AWAITING_RECEPTION,
            transporter,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId))
        );
        vm.prank(transporter);
        t.confirmDelivery(orderId);

        assertEq(
            uint8(t.getOrder(orderId).state),
            uint8(Traceability.OrderState.AwaitingReception)
        );
        // carton stays InTransit until the buyer confirms reception
        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.InTransit));
        assertFalse(t.getCarton(cartonId).activated);
    }

    function test_confirmDelivery_revertsForNonTransporter() public {
        (uint256 orderId, ) = _orderInTransit();
        address[3] memory callers = [coop1, seller, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Transporter
                )
            );
            t.confirmDelivery(orderId);
        }

        vm.prank(transporter2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOrderTransporter.selector,
                orderId,
                transporter2
            )
        );
        t.confirmDelivery(orderId);
    }

    function test_confirmDelivery_revertsWhenSenderRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.confirmDelivery(orderId);
    }

    function test_confirmDelivery_revertsWhenBuyerRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidBuyer.selector, seller));
        t.confirmDelivery(orderId);
    }

    function test_confirmDelivery_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Transporter
            )
        );
        t.confirmDelivery(orderId);
    }

    function test_confirmDelivery_revertsInWrongState() public {
        (uint256 readyId, ) = _orderReadyForPickup();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                readyId,
                Traceability.OrderState.ReadyForPickup
            )
        );
        t.confirmDelivery(readyId);

        (uint256 awaitingId, ) = _orderAwaitingReception();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                awaitingId,
                Traceability.OrderState.AwaitingReception
            )
        );
        t.confirmDelivery(awaitingId);

        (uint256 completedId, ) = _orderCompleted();
        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                completedId,
                Traceability.OrderState.Completed
            )
        );
        t.confirmDelivery(completedId);
    }

    function test_confirmDelivery_revertsForUnknownOrder() public {
        vm.prank(transporter);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.confirmDelivery(99);
    }

    // ------------------------------------------------------------------
    // confirmReception
    // ------------------------------------------------------------------

    function test_confirmReception_success() public {
        (uint256 orderId, uint256 cartonId) = _orderAwaitingReception();
        bytes32[] memory hashes = t.getCartonUnits(cartonId);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_COMPLETED,
            seller,
            uint64(block.timestamp),
            abi.encode(_ids(cartonId))
        );
        vm.prank(seller);
        t.confirmReception(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Completed));

        Traceability.Carton memory carton = t.getCarton(cartonId);
        assertEq(carton.owner, seller);
        assertEq(uint8(carton.state), uint8(Traceability.CartonState.InStock));
        assertTrue(carton.activated);

        for (uint256 i; i < hashes.length; ++i) {
            (, address owner, , bool sold, ) = t.units(hashes[i]);
            assertEq(owner, seller);
            assertFalse(sold);
        }
    }

    function test_confirmReception_success_multipleCartons() public {
        (uint256 c1, bytes32[] memory h1) = _createCarton(coop1, 2);
        (uint256 c2, bytes32[] memory h2) = _createCarton(coop1, 2);
        uint256 orderId = _createOrder(seller, coop1, transporter, 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = c1;
        ids[1] = c2;
        vm.prank(coop1);
        t.acceptOrder(orderId, ids);
        vm.prank(coop1);
        t.releaseToTransporter(orderId);
        vm.prank(transporter);
        t.confirmPickup(orderId);
        vm.prank(transporter);
        t.confirmDelivery(orderId);
        vm.prank(seller);
        t.confirmReception(orderId);

        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Completed));
        assertEq(t.getCarton(c1).owner, seller);
        assertEq(t.getCarton(c2).owner, seller);
        assertTrue(t.getCarton(c1).activated);
        assertTrue(t.getCarton(c2).activated);
        for (uint256 i; i < 2; ++i) {
            (, address owner1, , , ) = t.units(h1[i]);
            (, address owner2, , , ) = t.units(h2[i]);
            assertEq(owner1, seller);
            assertEq(owner2, seller);
        }
    }

    function test_confirmReception_revertsForNonBuyer() public {
        (uint256 orderId, ) = _orderAwaitingReception();

        // sender and transporter do not have the Seller role
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Seller
            )
        );
        t.confirmReception(orderId);

        vm.prank(transporter);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                transporter,
                Traceability.Role.Seller
            )
        );
        t.confirmReception(orderId);

        // another seller passes the role check, then fails the buyer check
        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderBuyer.selector, orderId, seller2)
        );
        t.confirmReception(orderId);
    }

    function test_confirmReception_revertsWhenBuyerRemoved() public {
        (uint256 orderId, ) = _orderAwaitingReception();
        vm.prank(admin);
        t.removeActor(seller);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                seller,
                Traceability.Role.Seller
            )
        );
        t.confirmReception(orderId);
    }

    function test_confirmReception_revertsWhenSenderRemoved() public {
        (uint256 orderId, ) = _orderAwaitingReception();
        vm.prank(admin);
        t.removeActor(coop1);

        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidSender.selector, coop1));
        t.confirmReception(orderId);
    }

    function test_confirmReception_revertsWhenTransporterRemoved() public {
        (uint256 orderId, ) = _orderAwaitingReception();
        vm.prank(admin);
        t.removeActor(transporter);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidTransporter.selector, transporter)
        );
        t.confirmReception(orderId);
    }

    function test_confirmReception_revertsInWrongState() public {
        (uint256 inTransitId, ) = _orderInTransit();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                inTransitId,
                Traceability.OrderState.InTransit
            )
        );
        t.confirmReception(inTransitId);

        (uint256 completedId, ) = _orderCompleted();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                completedId,
                Traceability.OrderState.Completed
            )
        );
        t.confirmReception(completedId);
    }

    function test_confirmReception_revertsForUnknownOrder() public {
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.confirmReception(99);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";
import {Vm} from "forge-std/Vm.sol";

contract FlowTest is BaseTest {
    bytes32 internal constant HISTORY_TOPIC =
        keccak256("History(uint256,uint256,bytes32,bytes32,address,uint64,bytes)");

    function _decodeAction(Vm.Log memory log) internal pure returns (bytes32 action) {
        (action, , , ) = abi.decode(log.data, (bytes32, address, uint64, bytes));
    }

    function _expectedActions() internal pure returns (bytes32[10] memory a) {
        a = [
            ACTION_CARTON_CREATED,
            ACTION_ORDER_CREATED,
            ACTION_ORDER_ACCEPTED,
            ACTION_ORDER_READY_FOR_PICKUP,
            ACTION_ORDER_PICKED_UP,
            ACTION_STEP_ADDED,
            ACTION_ORDER_AWAITING_RECEPTION,
            ACTION_ORDER_COMPLETED,
            ACTION_CARTON_OPENED,
            ACTION_UNIT_SOLD
        ];
    }

    /// @dev Full journey: coop1 creates a carton of 10 units, seller orders it,
    /// coop1 accepts and releases, transporter picks up, adds a step and delivers,
    /// seller receives, opens and sells the first unit.
    function _runFullFlow()
        internal
        returns (uint256 cartonId, uint256 orderId, bytes32[] memory hashes)
    {
        hashes = _hashes(10);

        vm.prank(coop1);
        cartonId = t.createCarton(PRODUCT_HASH, hashes);

        vm.prank(seller);
        orderId = t.createOrder(coop1, transporter, 1);

        vm.prank(coop1);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(coop1);
        t.releaseToTransporter(orderId);

        vm.prank(transporter);
        t.confirmPickup(orderId);
        vm.prank(transporter);
        t.addStep(orderId, "Checkpoint", "Casablanca");
        vm.prank(transporter);
        t.confirmDelivery(orderId);

        vm.prank(seller);
        t.confirmReception(orderId);
        vm.prank(seller);
        t.openCarton(cartonId);

        vm.prank(seller);
        t.markSold(hashes[0]);
    }

    function test_fullFlow_finalState() public {
        (uint256 cartonId, uint256 orderId, bytes32[] memory hashes) = _runFullFlow();

        Traceability.Order memory order = t.getOrder(orderId);
        assertEq(uint8(order.state), uint8(Traceability.OrderState.Completed));
        assertEq(order.origin, coop1);

        Traceability.Carton memory carton = t.getCarton(cartonId);
        assertEq(carton.owner, seller);
        assertEq(carton.origin, coop1);
        assertEq(uint8(carton.state), uint8(Traceability.CartonState.Opened));
        assertTrue(carton.activated);
        assertEq(carton.unitHashes.length, 10);

        (, address owner, bool exists, bool sold, address offeredTo) = t.units(hashes[0]);
        assertTrue(exists);
        assertEq(owner, seller);
        assertTrue(sold);
        assertEq(offeredTo, address(0));

        // the other 9 units are still unsold
        for (uint256 i = 1; i < 10; ++i) {
            (, address uOwner, bool uExists, bool uSold, ) = t.units(hashes[i]);
            assertTrue(uExists);
            assertEq(uOwner, seller);
            assertFalse(uSold);
        }
    }

    function test_fullFlow_historyEvents() public {
        vm.recordLogs();
        (uint256 cartonId, uint256 orderId, ) = _runFullFlow();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // 10 state changes -> 10 History events
        assertEq(logs.length, 10);
        bytes32[10] memory expectedActions = _expectedActions();

        uint256 previousTimestamp;
        for (uint256 i; i < logs.length; ++i) {
            assertEq(logs[i].emitter, address(t));
            assertEq(logs[i].topics.length, 4);
            assertEq(logs[i].topics[0], HISTORY_TOPIC);
            assertEq(_decodeAction(logs[i]), expectedActions[i]);

            (, address actor, uint64 timestamp, ) = abi.decode(
                logs[i].data,
                (bytes32, address, uint64, bytes)
            );
            assertEq(timestamp, uint64(block.timestamp));
            assertTrue(timestamp >= previousTimestamp);
            previousTimestamp = timestamp;

            if (i == 0) {
                assertEq(logs[i].topics[1], bytes32(cartonId));
                assertEq(logs[i].topics[2], bytes32(0));
                assertEq(logs[i].topics[3], bytes32(0));
                assertEq(actor, coop1);
            } else if (i <= 7) {
                assertEq(logs[i].topics[1], bytes32(0));
                assertEq(logs[i].topics[2], bytes32(orderId));
                assertEq(logs[i].topics[3], bytes32(0));
                if (i == 1) assertEq(actor, seller);
                if (i == 2 || i == 3) assertEq(actor, coop1);
                if (i == 4 || i == 5 || i == 6) assertEq(actor, transporter);
                if (i == 7) assertEq(actor, seller);
            } else if (i == 8) {
                assertEq(logs[i].topics[1], bytes32(cartonId));
                assertEq(logs[i].topics[2], bytes32(0));
                assertEq(logs[i].topics[3], bytes32(0));
                assertEq(actor, seller);
            } else {
                assertEq(logs[i].topics[1], bytes32(cartonId));
                assertEq(logs[i].topics[2], bytes32(0));
                assertEq(logs[i].topics[3], keccak256(abi.encode("unit", 0, 0)));
                assertEq(actor, seller);
            }
        }
    }

    /// @dev Step data is ABI-encoded in the STEP_ADDED event and can be decoded.
    function test_fullFlow_stepDataDecodable() public {
        (uint256 orderId, ) = _orderInTransit();
        vm.recordLogs();
        vm.prank(transporter);
        t.addStep(orderId, "Douane", "Tanger Med");

        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        (, , , bytes memory data) = abi.decode(
            logs[0].data,
            (bytes32, address, uint64, bytes)
        );
        (string memory stepType, string memory place) = abi.decode(data, (string, string));
        assertEq(stepType, "Douane");
        assertEq(place, "Tanger Med");
    }

    /// @dev Resale: seller sells a carton to seller2, who opens it and sells a unit.
    function test_fullFlow_resaleBetweenSellers() public {
        (uint256 cartonId, bytes32[] memory hashes) = _cartonOwnedBySeller(seller, 3);

        uint256 orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(seller);
        t.releaseToTransporter(orderId);
        vm.prank(transporter);
        t.confirmPickup(orderId);
        vm.prank(transporter);
        t.addStep(orderId, "Depot", "Rabat");
        vm.prank(transporter);
        t.confirmDelivery(orderId);
        vm.prank(seller2);
        t.confirmReception(orderId);

        assertEq(t.getOrder(orderId).origin, coop1);
        assertEq(t.getCarton(cartonId).owner, seller2);
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Completed));

        vm.prank(seller2);
        t.openCarton(cartonId);
        vm.prank(seller2);
        t.markSold(hashes[0]);

        (, address owner, , bool sold, ) = t.units(hashes[0]);
        assertEq(owner, seller2);
        assertTrue(sold);
    }

    /// @dev Wrong wallet is refused at each step of a live order.
    function test_wrongWalletRefusedAtEachStep() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();

        // wrong cooperative tries to accept
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderSender.selector, orderId, coop2)
        );
        t.acceptOrder(orderId, _ids(cartonId));

        vm.prank(coop1);
        t.acceptOrder(orderId, _ids(cartonId));

        // buyer tries to release
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderSender.selector, orderId, seller)
        );
        t.releaseToTransporter(orderId);

        vm.prank(coop1);
        t.releaseToTransporter(orderId);

        // wrong transporter tries to pick up
        vm.prank(transporter2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.NotOrderTransporter.selector,
                orderId,
                transporter2
            )
        );
        t.confirmPickup(orderId);

        vm.prank(transporter);
        t.confirmPickup(orderId);

        // seller tries to deliver
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                seller,
                Traceability.Role.Transporter
            )
        );
        t.confirmDelivery(orderId);

        // confirming reception before delivery is refused
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidOrderState.selector,
                orderId,
                Traceability.OrderState.InTransit
            )
        );
        t.confirmReception(orderId);

        vm.prank(transporter);
        t.confirmDelivery(orderId);

        // wrong seller tries to receive
        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOrderBuyer.selector, orderId, seller2)
        );
        t.confirmReception(orderId);

        vm.prank(seller);
        t.confirmReception(orderId);
        assertEq(uint8(t.getOrder(orderId).state), uint8(Traceability.OrderState.Completed));
    }
}

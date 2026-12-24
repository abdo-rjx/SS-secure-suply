// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract ActorCartonTest is BaseTest {

    // ------------------------------------------------------------------
    // setActor
    // ------------------------------------------------------------------

    function test_setActor_grantsEachRole() public {
        address a = makeAddr("newCoop");
        address b = makeAddr("newTransporter");
        address c = makeAddr("newSeller");

        vm.startPrank(admin);
        t.setActor(a, Traceability.Role.Cooperative);
        t.setActor(b, Traceability.Role.Transporter);
        t.setActor(c, Traceability.Role.Seller);
        vm.stopPrank();

        assertEq(uint8(t.getRole(a)), uint8(Traceability.Role.Cooperative));
        assertEq(uint8(t.getRole(b)), uint8(Traceability.Role.Transporter));
        assertEq(uint8(t.getRole(c)), uint8(Traceability.Role.Seller));
        assertEq(uint8(t.getRole(visitor)), uint8(Traceability.Role.None));
    }

    function test_setActor_emitsHistoryEvent() public {
        address a = makeAddr("newSeller");
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            0,
            0,
            ACTION_ACTOR_SET,
            admin,
            uint64(block.timestamp),
            abi.encode(a, Traceability.Role.Seller)
        );
        vm.prank(admin);
        t.setActor(a, Traceability.Role.Seller);
    }

    function test_setActor_revertsForNonAdmin() public {
        address[2] memory callers = [visitor, coop1];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, callers[i])
            );
            t.setActor(makeAddr("x"), Traceability.Role.Seller);
        }
        // also a role holder cannot act as admin
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, seller)
        );
        t.setActor(makeAddr("x"), Traceability.Role.Seller);
    }

    function test_setActor_revertsForZeroAddress() public {
        vm.prank(admin);
        vm.expectRevert(Traceability.ZeroAddress.selector);
        t.setActor(address(0), Traceability.Role.Seller);
    }

    function test_setActor_revertsForRoleNone() public {
        vm.prank(admin);
        vm.expectRevert(Traceability.InvalidRole.selector);
        t.setActor(makeAddr("x"), Traceability.Role.None);
    }

    function test_setActor_revertsWhenAccountAlreadyHasRole() public {
        address a = makeAddr("alreadySeller");
        vm.prank(admin);
        t.setActor(a, Traceability.Role.Seller);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.ActorAlreadyHasRole.selector,
                a,
                Traceability.Role.Seller
            )
        );
        t.setActor(a, Traceability.Role.Cooperative);
    }

    function test_setActor_restoresRemovedWalletToSameRole() public {
        address a = makeAddr("restoredSeller");
        vm.startPrank(admin);
        t.setActor(a, Traceability.Role.Seller);
        t.removeActor(a);
        t.setActor(a, Traceability.Role.Seller);
        vm.stopPrank();

        assertEq(uint8(t.getRole(a)), uint8(Traceability.Role.Seller));
        assertEq(uint8(t.lastRole(a)), uint8(Traceability.Role.Seller));
    }

    function test_setActor_revertsWhenRestoringRemovedWalletToOtherRole() public {
        address a = makeAddr("removedCoop");
        vm.startPrank(admin);
        t.setActor(a, Traceability.Role.Cooperative);
        t.removeActor(a);
        vm.stopPrank();

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.RoleMismatch.selector,
                a,
                Traceability.Role.Cooperative,
                Traceability.Role.Seller
            )
        );
        t.setActor(a, Traceability.Role.Seller);

        // the role stays None after the refused change
        assertEq(uint8(t.getRole(a)), uint8(Traceability.Role.None));

        // restoring the original role still works
        vm.prank(admin);
        t.setActor(a, Traceability.Role.Cooperative);
        assertEq(uint8(t.getRole(a)), uint8(Traceability.Role.Cooperative));
    }

    function test_setActor_restoreStillRefusesWalletWithActiveRole() public {
        address a = makeAddr("activeCoop");
        vm.startPrank(admin);
        t.setActor(a, Traceability.Role.Cooperative);
        t.removeActor(a);
        t.setActor(a, Traceability.Role.Cooperative);
        vm.stopPrank();

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.ActorAlreadyHasRole.selector,
                a,
                Traceability.Role.Cooperative
            )
        );
        t.setActor(a, Traceability.Role.Cooperative);
    }

    function test_setActor_removedWalletCannotTakeAnyOtherRole() public {
        address a = makeAddr("removedTransporter");
        vm.startPrank(admin);
        t.setActor(a, Traceability.Role.Transporter);
        t.removeActor(a);
        vm.stopPrank();

        Traceability.Role[2] memory roles = [
            Traceability.Role.Cooperative,
            Traceability.Role.Seller
        ];
        for (uint256 i; i < roles.length; ++i) {
            vm.prank(admin);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.RoleMismatch.selector,
                    a,
                    Traceability.Role.Transporter,
                    roles[i]
                )
            );
            t.setActor(a, roles[i]);
        }
    }

    // ------------------------------------------------------------------
    // removeActor
    // ------------------------------------------------------------------

    function test_removeActor_revokesRole() public {
        vm.warp(1_700_000_000);
        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            0,
            0,
            0,
            ACTION_ACTOR_REMOVED,
            admin,
            uint64(block.timestamp),
            abi.encode(seller2, Traceability.Role.Seller)
        );
        vm.prank(admin);
        t.removeActor(seller2);

        assertEq(uint8(t.getRole(seller2)), uint8(Traceability.Role.None));
    }

    function test_removeActor_revertsForNonAdmin() public {
        vm.prank(visitor);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, visitor)
        );
        t.removeActor(seller2);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, coop1)
        );
        t.removeActor(seller2);
    }

    function test_removeActor_revertsWhenNoRole() public {
        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.ActorNotFound.selector, visitor)
        );
        t.removeActor(visitor);
    }

    function test_removeActor_revertsForZeroAddress() public {
        vm.prank(admin);
        vm.expectRevert(Traceability.ZeroAddress.selector);
        t.removeActor(address(0));
    }

    // ------------------------------------------------------------------
    // createCarton
    // ------------------------------------------------------------------

    function test_createCarton_success() public {
        bytes32[] memory hashes = _hashes(3);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            1,
            0,
            0,
            ACTION_CARTON_CREATED,
            coop1,
            uint64(block.timestamp),
            abi.encode(PRODUCT_HASH, hashes)
        );
        vm.prank(coop1);
        uint256 cartonId = t.createCarton(PRODUCT_HASH, hashes);

        assertEq(cartonId, 1);
        assertEq(t.cartonCount(), 1);

        Traceability.Carton memory carton = t.getCarton(cartonId);
        assertEq(carton.id, 1);
        assertEq(carton.productHash, PRODUCT_HASH);
        assertEq(carton.origin, coop1);
        assertEq(carton.owner, coop1);
        assertEq(uint8(carton.state), uint8(Traceability.CartonState.InStock));
        assertFalse(carton.activated);
        assertEq(t.getCartonUnits(cartonId).length, 3);

        for (uint256 i; i < hashes.length; ++i) {
            (
                uint256 unitCartonId,
                address owner,
                bool exists,
                bool sold,
                address offeredTo
            ) = t.units(hashes[i]);
            assertEq(unitCartonId, cartonId);
            assertEq(owner, coop1);
            assertTrue(exists);
            assertFalse(sold);
            assertEq(offeredTo, address(0));
        }
    }

    function test_createCarton_success_tenUnits() public {
        bytes32[] memory hashes = _hashes(10);
        vm.prank(coop1);
        uint256 cartonId = t.createCarton(PRODUCT_HASH, hashes);

        assertEq(t.getCartonUnits(cartonId).length, 10);
        for (uint256 i; i < 10; ++i) {
            (uint256 unitCartonId, , bool exists, , ) = t.units(hashes[i]);
            assertEq(unitCartonId, cartonId);
            assertTrue(exists);
        }
    }

    function test_createCarton_revertsForNonCooperative() public {
        bytes32[] memory hashes = _hashes(2);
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
            t.createCarton(PRODUCT_HASH, hashes);
        }
    }

    function test_createCarton_revertsForZeroUnits() public {
        bytes32[] memory hashes = new bytes32[](0);
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidUnitCount.selector, 0));
        t.createCarton(PRODUCT_HASH, hashes);
    }

    function test_createCarton_revertsForElevenUnits() public {
        bytes32[] memory hashes = _hashes(11);
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.InvalidUnitCount.selector, 11));
        t.createCarton(PRODUCT_HASH, hashes);
    }

    function test_createCarton_revertsForDuplicateHashInSameCall() public {
        bytes32[] memory hashes = _hashes(2);
        hashes[1] = hashes[0];
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadyUsed.selector, hashes[0])
        );
        t.createCarton(PRODUCT_HASH, hashes);
    }

    function test_createCarton_revertsForHashUsedByOtherCarton() public {
        (, bytes32[] memory hashes) = _createCarton(coop1, 2);
        bytes32[] memory reuse = new bytes32[](1);
        reuse[0] = hashes[1];

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadyUsed.selector, hashes[1])
        );
        t.createCarton(PRODUCT_HASH, reuse);

        // another cooperative cannot reuse the hash either
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadyUsed.selector, hashes[1])
        );
        t.createCarton(PRODUCT_HASH, reuse);
    }

    function test_createCarton_revertsForHashOfCancelledCarton() public {
        (uint256 cartonId, bytes32[] memory hashes) = _createCarton(coop1, 2);
        vm.prank(coop1);
        t.cancelCarton(cartonId);

        bytes32[] memory reuse = new bytes32[](1);
        reuse[0] = hashes[0];
        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadyUsed.selector, hashes[0])
        );
        t.createCarton(PRODUCT_HASH, reuse);
    }

    // ------------------------------------------------------------------
    // cancelCarton
    // ------------------------------------------------------------------

    function test_cancelCarton_success() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            0,
            ACTION_CARTON_CANCELLED,
            coop1,
            uint64(block.timestamp),
            ""
        );
        vm.prank(coop1);
        t.cancelCarton(cartonId);

        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Cancelled));
        // nothing is deleted
        assertEq(t.getCartonUnits(cartonId).length, 2);
    }

    function test_cancelCarton_revertsForNonCooperativeCaller() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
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
            t.cancelCarton(cartonId);
        }
    }

    function test_cancelCarton_revertsForOtherCooperative() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
        vm.prank(coop2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotCartonOrigin.selector, cartonId, coop2)
        );
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsWhenCooperativeRemoved() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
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
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsWhenReserved() public {
        (uint256 orderId, uint256 cartonId) = _orderRequested();
        vm.prank(coop1);
        t.acceptOrder(orderId, _ids(cartonId));

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Reserved
            )
        );
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsWhenBlocked() public {
        (uint256 orderId, uint256 cartonId) = _orderReadyForPickup();
        vm.prank(coop1);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Blocked
            )
        );
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsWhenAlreadyCancelled() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
        vm.prank(coop1);
        t.cancelCarton(cartonId);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Cancelled
            )
        );
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsWhenOwnedBySeller() public {
        (uint256 cartonId, ) = _orderCompleted();
        assertEq(t.getCarton(cartonId).owner, seller);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotOwned.selector, cartonId, coop1)
        );
        t.cancelCarton(cartonId);
    }

    function test_cancelCarton_revertsForUnknownCarton() public {
        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 0));
        t.cancelCarton(0);

        vm.prank(coop1);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 99));
        t.cancelCarton(99);
    }

    // ------------------------------------------------------------------
    // Getters
    // ------------------------------------------------------------------

    function test_getters_revertForUnknownIds() public {
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 0));
        t.getCarton(0);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 99));
        t.getCarton(99);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 99));
        t.getCartonUnits(99);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 0));
        t.getOrder(0);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.getOrder(99);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OrderNotFound.selector, 99));
        t.getOrderCartons(99);
    }
}

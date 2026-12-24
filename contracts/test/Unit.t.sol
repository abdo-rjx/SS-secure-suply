// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BaseTest} from "./Base.t.sol";
import {Traceability} from "../src/Traceability.sol";

contract UnitTest is BaseTest {
    /// @dev Carton owned by `seller` (activated) and reserved in an order resold to seller2.
    function _sellerCartonAcceptedForResale()
        internal
        returns (uint256 cartonId, uint256 orderId)
    {
        (cartonId, ) = _cartonOwnedBySeller(seller, 2);
        orderId = _createOrder(seller2, seller, transporter, 1);
        vm.prank(seller);
        t.acceptOrder(orderId, _ids(cartonId));
    }

    // ------------------------------------------------------------------
    // openCarton
    // ------------------------------------------------------------------

    function test_openCarton_success() public {
        (uint256 orderId, uint256 cartonId) = _orderCompleted();
        orderId; // silence unused warning
        bytes32[] memory hashes = t.getCartonUnits(cartonId);
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            0,
            ACTION_CARTON_OPENED,
            seller,
            uint64(block.timestamp),
            ""
        );
        vm.prank(seller);
        t.openCarton(cartonId);

        assertEq(uint8(t.getCarton(cartonId).state), uint8(Traceability.CartonState.Opened));
        for (uint256 i; i < hashes.length; ++i) {
            (, address owner, bool exists, bool sold, ) = t.units(hashes[i]);
            assertEq(owner, seller);
            assertTrue(exists);
            assertFalse(sold);
        }
    }

    function test_openCarton_revertsForNonOwnerSeller() public {
        (uint256 orderId, uint256 cartonId) = _orderCompleted();
        orderId;
        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotOwned.selector, cartonId, seller2)
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsForNonSellerCaller() public {
        (uint256 cartonId, ) = _createCarton(coop1, 2);
        address[2] memory callers = [coop1, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Seller
                )
            );
            t.openCarton(cartonId);
        }
    }

    function test_openCarton_revertsWhenNotActivated() public {
        bytes32 hash = _newHash();
        uint256 cartonId = t.seedUnactivatedCarton(coop1, seller, hash);
        assertFalse(t.getCarton(cartonId).activated);
        assertEq(t.getCarton(cartonId).owner, seller);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotActivated.selector, cartonId)
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsWhenAlreadyOpened() public {
        (uint256 cartonId, ) = _openedUnit();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Opened
            )
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsWhenReserved() public {
        (uint256 cartonId, ) = _sellerCartonAcceptedForResale();
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Reserved
            )
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsWhenBlocked() public {
        (uint256 cartonId, uint256 orderId) = _sellerCartonAcceptedForResale();
        vm.prank(seller);
        t.releaseToTransporter(orderId);
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Blocked
            )
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsWhenCancelled() public {
        (uint256 cartonId, uint256 orderId) = _sellerCartonAcceptedForResale();
        vm.prank(seller);
        t.releaseToTransporter(orderId);
        vm.prank(transporter);
        t.reportProblem(orderId, keccak256("problem"));
        vm.prank(coop1);
        t.resolveProblem(orderId, false);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.InvalidCartonState.selector,
                cartonId,
                Traceability.CartonState.Cancelled
            )
        );
        t.openCarton(cartonId);
    }

    function test_openCarton_revertsForUnknownCarton() public {
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.CartonNotFound.selector, 99));
        t.openCarton(99);
    }

    // ------------------------------------------------------------------
    // offerUnit
    // ------------------------------------------------------------------

    function test_offerUnit_success() public {
        (uint256 cartonId, bytes32 codeHash) = _openedUnit();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            codeHash,
            ACTION_UNIT_OFFERED,
            seller,
            uint64(block.timestamp),
            abi.encode(seller2)
        );
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        (, address owner, , bool sold, address offeredTo) = t.units(codeHash);
        assertEq(owner, seller);
        assertFalse(sold);
        assertEq(offeredTo, seller2);
    }

    function test_offerUnit_revertsForNonOwner() public {
        (uint256 cartonId, bytes32 codeHash) = _openedUnit();
        cartonId;

        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitNotOwned.selector, codeHash, seller2)
        );
        t.offerUnit(codeHash, seller3);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Seller
            )
        );
        t.offerUnit(codeHash, seller2);

        vm.prank(visitor);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                visitor,
                Traceability.Role.Seller
            )
        );
        t.offerUnit(codeHash, seller2);
    }

    function test_offerUnit_revertsForUnknownUnit() public {
        bytes32 unknown = keccak256("unknown");
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.UnitNotFound.selector, unknown));
        t.offerUnit(unknown, seller2);
    }

    function test_offerUnit_revertsWhenCartonNotOpened() public {
        (uint256 cartonId, bytes32[] memory hashes) = _cartonOwnedBySeller(seller, 2);
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotOpened.selector, cartonId)
        );
        t.offerUnit(hashes[0], seller2);
    }

    function test_offerUnit_revertsWhenUnitSold() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.markSold(codeHash);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadySold.selector, codeHash)
        );
        t.offerUnit(codeHash, seller2);
    }

    function test_offerUnit_revertsWhenOfferPending() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OfferPending.selector, codeHash));
        t.offerUnit(codeHash, seller3);
    }

    function test_offerUnit_revertsWhenOfferingToSelf() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        vm.expectRevert(Traceability.CannotOfferToSelf.selector);
        t.offerUnit(codeHash, seller);
    }

    function test_offerUnit_revertsForNonSellerRecipient() public {
        (, bytes32 codeHash) = _openedUnit();
        address[4] memory bad = [coop1, transporter, visitor, address(0)];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(seller);
            vm.expectRevert(
                abi.encodeWithSelector(Traceability.InvalidRecipient.selector, bad[i])
            );
            t.offerUnit(codeHash, bad[i]);
        }

        // a removed seller cannot receive an offer
        vm.prank(admin);
        t.removeActor(seller2);
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.InvalidRecipient.selector, seller2)
        );
        t.offerUnit(codeHash, seller2);
    }

    // ------------------------------------------------------------------
    // cancelOffer
    // ------------------------------------------------------------------

    function test_cancelOffer_success() public {
        (uint256 cartonId, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        vm.warp(1_700_000_000);
        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            codeHash,
            ACTION_UNIT_OFFER_CANCELLED,
            seller,
            uint64(block.timestamp),
            ""
        );
        vm.prank(seller);
        t.cancelOffer(codeHash);

        (, address owner, , , address offeredTo) = t.units(codeHash);
        assertEq(owner, seller);
        assertEq(offeredTo, address(0));
    }

    function test_cancelOffer_revertsForNonOwner() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitNotOwned.selector, codeHash, seller2)
        );
        t.cancelOffer(codeHash);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Seller
            )
        );
        t.cancelOffer(codeHash);
    }

    function test_cancelOffer_revertsWhenNoOffer() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.NoOffer.selector, codeHash));
        t.cancelOffer(codeHash);
    }

    function test_cancelOffer_revertsForUnknownUnit() public {
        bytes32 unknown = keccak256("unknown");
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.UnitNotFound.selector, unknown));
        t.cancelOffer(unknown);
    }

    function test_cancelOffer_revertsWhenOwnerRemoved() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);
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
        t.cancelOffer(codeHash);
    }

    // ------------------------------------------------------------------
    // acceptUnit
    // ------------------------------------------------------------------

    function test_acceptUnit_success() public {
        (uint256 cartonId, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        vm.warp(1_700_000_000);
        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            codeHash,
            ACTION_UNIT_ACCEPTED,
            seller2,
            uint64(block.timestamp),
            abi.encode(seller, seller2)
        );
        vm.prank(seller2);
        t.acceptUnit(codeHash);

        (, address owner, bool exists, bool sold, address offeredTo) = t.units(codeHash);
        assertEq(owner, seller2);
        assertTrue(exists);
        assertFalse(sold);
        assertEq(offeredTo, address(0));
    }

    function test_acceptUnit_revertsForNonOfferedCaller() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        // the current owner cannot accept its own offer
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOfferedTo.selector, codeHash, seller)
        );
        t.acceptUnit(codeHash);

        // another seller cannot accept
        vm.prank(seller3);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.NotOfferedTo.selector, codeHash, seller3)
        );
        t.acceptUnit(codeHash);

        // non-sellers fail the role check
        address[2] memory callers = [coop1, visitor];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(
                abi.encodeWithSelector(
                    Traceability.Unauthorized.selector,
                    callers[i],
                    Traceability.Role.Seller
                )
            );
            t.acceptUnit(codeHash);
        }
    }

    function test_acceptUnit_revertsWhenNoOffer() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller2);
        vm.expectRevert(abi.encodeWithSelector(Traceability.NoOffer.selector, codeHash));
        t.acceptUnit(codeHash);
    }

    function test_acceptUnit_revertsWhenRecipientRemoved() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);
        vm.prank(admin);
        t.removeActor(seller2);

        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                seller2,
                Traceability.Role.Seller
            )
        );
        t.acceptUnit(codeHash);

        // the owner keeps the unit
        (, address owner, , , ) = t.units(codeHash);
        assertEq(owner, seller);
    }

    function test_acceptUnit_revertsForUnknownUnit() public {
        bytes32 unknown = keccak256("unknown");
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.UnitNotFound.selector, unknown));
        t.acceptUnit(unknown);
    }

    function test_acceptUnit_resaleToAnotherSeller() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);
        vm.prank(seller2);
        t.acceptUnit(codeHash);

        vm.prank(seller2);
        t.offerUnit(codeHash, seller3);
        vm.prank(seller3);
        t.acceptUnit(codeHash);

        (, address owner, , , ) = t.units(codeHash);
        assertEq(owner, seller3);
    }

    // ------------------------------------------------------------------
    // markSold
    // ------------------------------------------------------------------

    function test_markSold_success() public {
        (uint256 cartonId, bytes32 codeHash) = _openedUnit();
        vm.warp(1_700_000_000);

        vm.expectEmit(true, true, true, true, address(t));
        emit History(
            cartonId,
            0,
            codeHash,
            ACTION_UNIT_SOLD,
            seller,
            uint64(block.timestamp),
            ""
        );
        vm.prank(seller);
        t.markSold(codeHash);

        (, address owner, , bool sold, ) = t.units(codeHash);
        assertEq(owner, seller);
        assertTrue(sold);
    }

    function test_markSold_revertsForNonOwner() public {
        (, bytes32 codeHash) = _openedUnit();

        vm.prank(seller2);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitNotOwned.selector, codeHash, seller2)
        );
        t.markSold(codeHash);

        vm.prank(coop1);
        vm.expectRevert(
            abi.encodeWithSelector(
                Traceability.Unauthorized.selector,
                coop1,
                Traceability.Role.Seller
            )
        );
        t.markSold(codeHash);
    }

    function test_markSold_revertsWhenOfferPending() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.offerUnit(codeHash, seller2);

        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.OfferPending.selector, codeHash));
        t.markSold(codeHash);
    }

    function test_markSold_revertsWhenAlreadySold() public {
        (, bytes32 codeHash) = _openedUnit();
        vm.prank(seller);
        t.markSold(codeHash);

        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.UnitAlreadySold.selector, codeHash)
        );
        t.markSold(codeHash);
    }

    function test_markSold_revertsWhenCartonNotOpened() public {
        (uint256 cartonId, bytes32[] memory hashes) = _cartonOwnedBySeller(seller, 2);
        vm.prank(seller);
        vm.expectRevert(
            abi.encodeWithSelector(Traceability.CartonNotOpened.selector, cartonId)
        );
        t.markSold(hashes[0]);
    }

    function test_markSold_revertsForUnknownUnit() public {
        bytes32 unknown = keccak256("unknown");
        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(Traceability.UnitNotFound.selector, unknown));
        t.markSold(unknown);
    }

    function test_markSold_revertsWhenSellerRemoved() public {
        (, bytes32 codeHash) = _openedUnit();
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
        t.markSold(codeHash);
    }
}

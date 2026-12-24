// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {Traceability} from "../src/Traceability.sol";

/// @dev Test-only subclass. Adds no business logic to the production contract.
/// It can write storage because the mappings are public. It is used only to
/// build the unreachable state "InStock carton owned by a seller, not activated"
/// so the activated guard in openCarton can be tested.
contract TraceabilityHarness is Traceability {
    constructor(address initialOwner) Traceability(initialOwner) {}

    uint256 internal seedUnactivatedCount;

    function seedUnactivatedCarton(
        address origin,
        address owner,
        bytes32 unitHash
    ) external returns (uint256 cartonId) {
        cartonId = ++cartonCount;
        Carton storage carton = cartons[cartonId];
        carton.id = cartonId;
        carton.productHash = keccak256("seeded-product");
        carton.origin = origin;
        carton.owner = owner;
        carton.state = CartonState.InStock;
        carton.unitHashes.push(unitHash);
        units[unitHash] = Unit({
            cartonId: cartonId,
            owner: owner,
            exists: true,
            sold: false,
            offeredTo: address(0)
        });
        seedUnactivatedCount = cartonId;
    }
}

abstract contract BaseTest is Test {
    event History(
        uint256 indexed cartonId,
        uint256 indexed orderId,
        bytes32 indexed codeHash,
        bytes32 action,
        address actor,
        uint64 timestamp,
        bytes data
    );

    bytes32 internal constant ACTION_ACTOR_SET = "ACTOR_SET";
    bytes32 internal constant ACTION_ACTOR_REMOVED = "ACTOR_REMOVED";
    bytes32 internal constant ACTION_CARTON_CREATED = "CARTON_CREATED";
    bytes32 internal constant ACTION_CARTON_CANCELLED = "CARTON_CANCELLED";
    bytes32 internal constant ACTION_ORDER_CREATED = "ORDER_CREATED";
    bytes32 internal constant ACTION_ORDER_CANCELLED = "ORDER_CANCELLED";
    bytes32 internal constant ACTION_ORDER_REJECTED = "ORDER_REJECTED";
    bytes32 internal constant ACTION_ORDER_ACCEPTED = "ORDER_ACCEPTED";
    bytes32 internal constant ACTION_ORDER_READY_FOR_PICKUP = "ORDER_READY_FOR_PICKUP";
    bytes32 internal constant ACTION_TRANSPORT_DECLINED = "TRANSPORT_DECLINED";
    bytes32 internal constant ACTION_ORDER_PICKED_UP = "ORDER_PICKED_UP";
    bytes32 internal constant ACTION_STEP_ADDED = "STEP_ADDED";
    bytes32 internal constant ACTION_ORDER_AWAITING_RECEPTION = "ORDER_AWAITING_RECEPTION";
    bytes32 internal constant ACTION_ORDER_COMPLETED = "ORDER_COMPLETED";
    bytes32 internal constant ACTION_PROBLEM_REPORTED = "PROBLEM_REPORTED";
    bytes32 internal constant ACTION_PROBLEM_RESOLVED = "PROBLEM_RESOLVED";
    bytes32 internal constant ACTION_ORDER_FORCE_CANCELLED = "ORDER_FORCE_CANCELLED";
    bytes32 internal constant ACTION_CARTON_OPENED = "CARTON_OPENED";
    bytes32 internal constant ACTION_UNIT_OFFERED = "UNIT_OFFERED";
    bytes32 internal constant ACTION_UNIT_OFFER_CANCELLED = "UNIT_OFFER_CANCELLED";
    bytes32 internal constant ACTION_UNIT_ACCEPTED = "UNIT_ACCEPTED";
    bytes32 internal constant ACTION_UNIT_SOLD = "UNIT_SOLD";

    bytes32 internal constant PRODUCT_HASH = keccak256("product:argan-oil");

    TraceabilityHarness internal t;

    address internal admin = makeAddr("admin");
    address internal coop1 = makeAddr("coop1");
    address internal coop2 = makeAddr("coop2");
    address internal transporter = makeAddr("transporter");
    address internal transporter2 = makeAddr("transporter2");
    address internal seller = makeAddr("seller");
    address internal seller2 = makeAddr("seller2");
    address internal seller3 = makeAddr("seller3");
    address internal visitor = makeAddr("visitor");

    uint256 internal seed;

    function setUp() public virtual {
        t = new TraceabilityHarness(admin);
        vm.startPrank(admin);
        t.setActor(coop1, Traceability.Role.Cooperative);
        t.setActor(coop2, Traceability.Role.Cooperative);
        t.setActor(transporter, Traceability.Role.Transporter);
        t.setActor(transporter2, Traceability.Role.Transporter);
        t.setActor(seller, Traceability.Role.Seller);
        t.setActor(seller2, Traceability.Role.Seller);
        t.setActor(seller3, Traceability.Role.Seller);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    function _hashes(uint8 n) internal returns (bytes32[] memory out) {
        out = new bytes32[](n);
        for (uint8 i; i < n; ++i) {
            out[i] = keccak256(abi.encode("unit", seed++, i));
        }
    }

    function _newHash() internal returns (bytes32) {
        return keccak256(abi.encode("unit", seed++));
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = a;
    }

    function _createCarton(address coop, uint8 n) internal returns (uint256 id, bytes32[] memory hashes) {
        hashes = _hashes(n);
        vm.prank(coop);
        id = t.createCarton(PRODUCT_HASH, hashes);
    }

    function _createOrder(
        address buyer,
        address sender_,
        address transporter_,
        uint8 qty
    ) internal returns (uint256) {
        vm.prank(buyer);
        return t.createOrder(sender_, transporter_, qty);
    }

    /// @dev Order in Requested state, one carton owned by coop1.
    function _orderRequested() internal returns (uint256 orderId, uint256 cartonId) {
        (cartonId, ) = _createCarton(coop1, 3);
        orderId = _createOrder(seller, coop1, transporter, 1);
    }

    /// @dev Order in Accepted state, one carton Reserved by coop1.
    function _orderAccepted() internal returns (uint256 orderId, uint256 cartonId) {
        (orderId, cartonId) = _orderRequested();
        vm.prank(coop1);
        t.acceptOrder(orderId, _ids(cartonId));
    }

    /// @dev Order in ReadyForPickup state, one carton Reserved by coop1.
    function _orderReadyForPickup() internal returns (uint256 orderId, uint256 cartonId) {
        (orderId, cartonId) = _orderAccepted();
        vm.prank(coop1);
        t.releaseToTransporter(orderId);
    }

    /// @dev Order in InTransit state, one carton InTransit.
    function _orderInTransit() internal returns (uint256 orderId, uint256 cartonId) {
        (orderId, cartonId) = _orderReadyForPickup();
        vm.prank(transporter);
        t.confirmPickup(orderId);
    }

    /// @dev Order in AwaitingReception state, one carton InTransit.
    function _orderAwaitingReception() internal returns (uint256 orderId, uint256 cartonId) {
        (orderId, cartonId) = _orderInTransit();
        vm.prank(transporter);
        t.confirmDelivery(orderId);
    }

    /// @dev Order in Completed state, one carton (3 units) owned by seller, activated, InStock.
    function _orderCompleted() internal returns (uint256 orderId, uint256 cartonId) {
        (orderId, cartonId) = _orderAwaitingReception();
        vm.prank(seller);
        t.confirmReception(orderId);
    }

    /// @dev Completed order, carton Opened by seller.
    function _openedCarton()
        internal
        returns (uint256 orderId, uint256 cartonId, bytes32[] memory hashes)
    {
        (orderId, cartonId) = _orderCompleted();
        hashes = t.getCartonUnits(cartonId);
        vm.prank(seller);
        t.openCarton(cartonId);
    }

    /// @dev Opens one carton for `seller_` and returns the first unit hash.
    function _openedUnit() internal returns (uint256 cartonId, bytes32 codeHash) {
        bytes32[] memory hashes;
        (cartonId, hashes) = _cartonOwnedBySeller(seller, 2);
        codeHash = hashes[0];
        vm.prank(seller);
        t.openCarton(cartonId);
    }

    /// @dev Runs a coop1 -> seller_ delivery so seller_ owns an activated InStock carton.
    function _cartonOwnedBySeller(
        address seller_,
        uint8 units
    ) internal returns (uint256 cartonId, bytes32[] memory hashes) {
        return _cartonOwnedBySellerFrom(coop1, seller_, units);
    }

    /// @dev Runs a coop -> seller_ delivery so seller_ owns an activated InStock carton.
    function _cartonOwnedBySellerFrom(
        address coop,
        address seller_,
        uint8 units
    ) internal returns (uint256 cartonId, bytes32[] memory hashes) {
        (cartonId, hashes) = _createCarton(coop, units);
        uint256 orderId = _createOrder(seller_, coop, transporter, 1);
        vm.prank(coop);
        t.acceptOrder(orderId, _ids(cartonId));
        vm.prank(coop);
        t.releaseToTransporter(orderId);
        vm.prank(transporter);
        t.confirmPickup(orderId);
        vm.prank(transporter);
        t.confirmDelivery(orderId);
        vm.prank(seller_);
        t.confirmReception(orderId);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title Traceability
/// @notice Supply-chain traceability ledger: cooperatives create cartons of units,
/// cartons move to sellers through a transporter, sellers open cartons and sell units.
/// The chain stores only keccak256 hashes of unit codes. Nothing is ever deleted.
/// @dev Every state change emits one `History` event:
///      (cartonId, orderId, codeHash, action, actor, timestamp, data).
///      `data` is ABI-encoded per action, as documented in comments below.
contract Traceability is Ownable2Step {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum Role {
        None,
        Cooperative,
        Transporter,
        Seller
    }

    enum CartonState {
        InStock,
        Reserved,
        InTransit,
        Opened,
        Blocked,
        Cancelled
    }

    enum OrderState {
        Requested,
        Accepted,
        ReadyForPickup,
        InTransit,
        AwaitingReception,
        Completed,
        Rejected,
        Cancelled,
        Disputed
    }

    struct Carton {
        uint256 id;
        bytes32 productHash;
        address origin; // origin cooperative
        address owner;
        CartonState state;
        bool activated; // true after a seller confirms reception
        bytes32[] unitHashes;
    }

    struct Unit {
        uint256 cartonId;
        address owner;
        bool exists;
        bool sold;
        address offeredTo; // address(0) when no offer is pending
    }

    struct Order {
        uint256 id;
        address sender; // owner of the cartons (cooperative or seller)
        address transporter;
        address buyer; // seller
        address origin; // origin cooperative of the accepted cartons
        uint8 quantity; // number of cartons
        OrderState state;
        OrderState previousState; // state before a dispute, used by resolveProblem(resume)
        uint256[] cartonIds;
    }

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    /// @notice One history event per state change.
    /// @param cartonId carton concerned, or 0
    /// @param orderId order concerned, or 0
    /// @param codeHash unit code hash concerned, or 0
    /// @param action action code (ASCII, left aligned in bytes32)
    /// @param actor address that made the change
    /// @param timestamp block timestamp
    /// @param data ABI-encoded payload for the action
    event History(
        uint256 indexed cartonId,
        uint256 indexed orderId,
        bytes32 indexed codeHash,
        bytes32 action,
        address actor,
        uint64 timestamp,
        bytes data
    );

    // ---------------------------------------------------------------------
    // Action codes
    // ---------------------------------------------------------------------

    // data = abi.encode(address account, Role role)
    bytes32 internal constant ACTION_ACTOR_SET = "ACTOR_SET";
    // data = abi.encode(address account, Role previousRole)
    bytes32 internal constant ACTION_ACTOR_REMOVED = "ACTOR_REMOVED";

    // data = abi.encode(bytes32 productHash, bytes32[] unitHashes)
    bytes32 internal constant ACTION_CARTON_CREATED = "CARTON_CREATED";
    bytes32 internal constant ACTION_CARTON_CANCELLED = "CARTON_CANCELLED";

    // data = abi.encode(address sender, address transporter, uint8 quantity)
    bytes32 internal constant ACTION_ORDER_CREATED = "ORDER_CREATED";
    bytes32 internal constant ACTION_ORDER_CANCELLED = "ORDER_CANCELLED";
    bytes32 internal constant ACTION_ORDER_REJECTED = "ORDER_REJECTED";
    // data = abi.encode(uint256[] cartonIds, address originCooperative)
    bytes32 internal constant ACTION_ORDER_ACCEPTED = "ORDER_ACCEPTED";
    bytes32 internal constant ACTION_ORDER_READY_FOR_PICKUP = "ORDER_READY_FOR_PICKUP";
    // data = abi.encode(uint256[] cartonIds)
    bytes32 internal constant ACTION_TRANSPORT_DECLINED = "TRANSPORT_DECLINED";
    // data = abi.encode(uint256[] cartonIds)
    bytes32 internal constant ACTION_ORDER_PICKED_UP = "ORDER_PICKED_UP";
    // data = abi.encode(string stepType, string place)
    bytes32 internal constant ACTION_STEP_ADDED = "STEP_ADDED";
    // data = abi.encode(uint256[] cartonIds)
    bytes32 internal constant ACTION_ORDER_AWAITING_RECEPTION = "ORDER_AWAITING_RECEPTION";
    // data = abi.encode(uint256[] cartonIds)
    bytes32 internal constant ACTION_ORDER_COMPLETED = "ORDER_COMPLETED";
    // data = abi.encode(uint256[] cartonIds, bytes32 reasonHash)
    bytes32 internal constant ACTION_PROBLEM_REPORTED = "PROBLEM_REPORTED";
    // data = abi.encode(uint256[] cartonIds, bool resume)
    bytes32 internal constant ACTION_PROBLEM_RESOLVED = "PROBLEM_RESOLVED";
    // data = abi.encode(uint256[] cartonIds, bool cartonsCancelled)
    bytes32 internal constant ACTION_ORDER_FORCE_CANCELLED = "ORDER_FORCE_CANCELLED";

    bytes32 internal constant ACTION_CARTON_OPENED = "CARTON_OPENED";
    // data = abi.encode(address to)
    bytes32 internal constant ACTION_UNIT_OFFERED = "UNIT_OFFERED";
    bytes32 internal constant ACTION_UNIT_OFFER_CANCELLED = "UNIT_OFFER_CANCELLED";
    // data = abi.encode(address from, address to)
    bytes32 internal constant ACTION_UNIT_ACCEPTED = "UNIT_ACCEPTED";
    bytes32 internal constant ACTION_UNIT_SOLD = "UNIT_SOLD";

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error ZeroAddress();
    error InvalidRole();
    error ActorAlreadyHasRole(address account, Role role);
    error ActorNotFound(address account);
    error RoleMismatch(address account, Role previousRole, Role requestedRole);
    error Unauthorized(address caller, Role required);

    error InvalidUnitCount(uint256 count);
    error UnitAlreadyUsed(bytes32 codeHash);
    error CartonNotFound(uint256 cartonId);
    error OrderNotFound(uint256 orderId);
    error UnitNotFound(bytes32 codeHash);

    error CartonNotOwned(uint256 cartonId, address caller);
    error NotCartonOrigin(uint256 cartonId, address caller);
    error NotOriginCooperative(uint256 orderId, address caller);
    error InvalidCartonState(uint256 cartonId, CartonState state);
    error CartonNotActivated(uint256 cartonId);
    error CartonNotOpened(uint256 cartonId);

    error InvalidOrderState(uint256 orderId, OrderState state);
    error NotOrderSender(uint256 orderId, address caller);
    error NotOrderBuyer(uint256 orderId, address caller);
    error NotOrderTransporter(uint256 orderId, address caller);
    error NotOrderParty(uint256 orderId, address caller);
    error NoRemovedParty(uint256 orderId);

    error InvalidQuantity(uint256 quantity);
    error BuyerIsSender();
    error InvalidSender(address sender);
    error InvalidBuyer(address buyer);
    error InvalidTransporter(address transporter);
    error WrongCartonCount(uint256 expected, uint256 got);
    error CartonsDifferentOrigin(uint256 cartonId);
    error PlaceTooLong(uint256 length);
    error StepTypeTooLong(uint256 length);

    error UnitNotOwned(bytes32 codeHash, address caller);
    error UnitAlreadySold(bytes32 codeHash);
    error OfferPending(bytes32 codeHash);
    error NoOffer(bytes32 codeHash);
    error NotOfferedTo(bytes32 codeHash, address caller);
    error CannotOfferToSelf();
    error InvalidRecipient(address to);

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    uint256 public cartonCount;
    uint256 public orderCount;

    mapping(address => Role) public roles;
    // Last role held before removal. A removed wallet can only be restored to it.
    mapping(address => Role) public lastRole;
    mapping(uint256 => Carton) public cartons;
    mapping(bytes32 => Unit) public units;
    mapping(uint256 => Order) public orders;

    constructor(address initialOwner) Ownable(initialOwner) {}

    // ---------------------------------------------------------------------
    // Modifiers and internal helpers
    // ---------------------------------------------------------------------

    modifier onlyRole(Role role) {
        if (roles[msg.sender] != role) revert Unauthorized(msg.sender, role);
        _;
    }

    function _isSenderRole(address account) internal view returns (bool) {
        Role role = roles[account];
        return role == Role.Cooperative || role == Role.Seller;
    }

    /// @dev A party to an order must still hold an approved role.
    function _requireParties(Order storage order) internal view {
        if (!_isSenderRole(order.sender)) revert InvalidSender(order.sender);
        if (roles[order.buyer] != Role.Seller) revert InvalidBuyer(order.buyer);
        if (roles[order.transporter] != Role.Transporter) revert InvalidTransporter(order.transporter);
    }

    function _getCarton(uint256 cartonId) internal view returns (Carton storage) {
        if (cartonId == 0 || cartonId > cartonCount) revert CartonNotFound(cartonId);
        return cartons[cartonId];
    }

    function _getOrder(uint256 orderId) internal view returns (Order storage) {
        if (orderId == 0 || orderId > orderCount) revert OrderNotFound(orderId);
        return orders[orderId];
    }

    function _getUnit(bytes32 codeHash) internal view returns (Unit storage) {
        if (!units[codeHash].exists) revert UnitNotFound(codeHash);
        return units[codeHash];
    }

    function _cartonStateForOrderState(OrderState orderState) internal pure returns (CartonState) {
        if (orderState == OrderState.ReadyForPickup) return CartonState.Reserved;
        return CartonState.InTransit;
    }

    // ---------------------------------------------------------------------
    // Admin (contract owner)
    // ---------------------------------------------------------------------

    /// @notice Grant one role to one account. One wallet has one role.
    function setActor(address account, Role role) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        if (role == Role.None) revert InvalidRole();
        Role current = roles[account];
        if (current != Role.None) revert ActorAlreadyHasRole(account, current);
        Role previous = lastRole[account];
        if (previous != Role.None && previous != role) {
            revert RoleMismatch(account, previous, role);
        }
        roles[account] = role;
        emit History(
            0,
            0,
            0,
            ACTION_ACTOR_SET,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(account, role)
        );
    }

    /// @notice Revoke the role of an account.
    function removeActor(address account) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        Role current = roles[account];
        if (current == Role.None) revert ActorNotFound(account);
        roles[account] = Role.None;
        lastRole[account] = current;
        emit History(
            0,
            0,
            0,
            ACTION_ACTOR_REMOVED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(account, current)
        );
    }

    // ---------------------------------------------------------------------
    // Cooperative: cartons
    // ---------------------------------------------------------------------

    /// @notice Create a carton of 1 to 10 units. Unit hashes must be new.
    function createCarton(
        bytes32 productHash,
        bytes32[] calldata unitHashes
    ) external onlyRole(Role.Cooperative) returns (uint256 cartonId) {
        uint256 len = unitHashes.length;
        if (len == 0 || len > 10) revert InvalidUnitCount(len);

        cartonId = ++cartonCount;
        Carton storage carton = cartons[cartonId];
        carton.id = cartonId;
        carton.productHash = productHash;
        carton.origin = msg.sender;
        carton.owner = msg.sender;
        carton.state = CartonState.InStock;

        for (uint256 i; i < len; ++i) {
            bytes32 hash = unitHashes[i];
            if (units[hash].exists) revert UnitAlreadyUsed(hash);
            units[hash] = Unit({
                cartonId: cartonId,
                owner: msg.sender,
                exists: true,
                sold: false,
                offeredTo: address(0)
            });
            carton.unitHashes.push(hash);
        }

        emit History(
            cartonId,
            0,
            0,
            ACTION_CARTON_CREATED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(productHash, unitHashes)
        );
    }

    /// @notice Cancel a carton that is still InStock and owned by its origin cooperative.
    function cancelCarton(uint256 cartonId) external onlyRole(Role.Cooperative) {
        Carton storage carton = _getCarton(cartonId);
        if (carton.origin != msg.sender) revert NotCartonOrigin(cartonId, msg.sender);
        if (carton.owner != msg.sender) revert CartonNotOwned(cartonId, msg.sender);
        if (carton.state != CartonState.InStock) revert InvalidCartonState(cartonId, carton.state);

        carton.state = CartonState.Cancelled;

        emit History(
            cartonId,
            0,
            0,
            ACTION_CARTON_CANCELLED,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    // ---------------------------------------------------------------------
    // Orders
    // ---------------------------------------------------------------------

    /// @notice A seller (buyer) requests cartons from a sender (cooperative or seller)
    /// carried by an approved transporter.
    function createOrder(
        address sender,
        address transporter,
        uint8 quantity
    ) external onlyRole(Role.Seller) returns (uint256 orderId) {
        if (quantity == 0 || quantity > 10) revert InvalidQuantity(quantity);
        if (sender == msg.sender) revert BuyerIsSender();
        if (!_isSenderRole(sender)) revert InvalidSender(sender);
        if (roles[transporter] != Role.Transporter) revert InvalidTransporter(transporter);

        orderId = ++orderCount;
        Order storage order = orders[orderId];
        order.id = orderId;
        order.sender = sender;
        order.transporter = transporter;
        order.buyer = msg.sender;
        order.quantity = quantity;
        order.state = OrderState.Requested;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_CREATED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(sender, transporter, quantity)
        );
    }

    /// @notice Buyer cancels a Requested order.
    function cancelOrder(uint256 orderId) external onlyRole(Role.Seller) {
        Order storage order = _getOrder(orderId);
        if (order.buyer != msg.sender) revert NotOrderBuyer(orderId, msg.sender);
        if (order.state != OrderState.Requested) revert InvalidOrderState(orderId, order.state);

        order.state = OrderState.Cancelled;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_CANCELLED,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    /// @notice Sender rejects a Requested order.
    function rejectOrder(uint256 orderId) external {
        Order storage order = _getOrder(orderId);
        if (order.sender != msg.sender) revert NotOrderSender(orderId, msg.sender);
        if (!_isSenderRole(msg.sender)) revert InvalidSender(msg.sender);
        if (order.state != OrderState.Requested) revert InvalidOrderState(orderId, order.state);

        order.state = OrderState.Rejected;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_REJECTED,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    /// @notice Sender reserves the exact number of cartons for the order.
    function acceptOrder(uint256 orderId, uint256[] calldata cartonIds) external {
        Order storage order = _getOrder(orderId);
        if (order.sender != msg.sender) revert NotOrderSender(orderId, msg.sender);
        // Fails if the sender, buyer or transporter was removed.
        _requireParties(order);
        if (order.state != OrderState.Requested) revert InvalidOrderState(orderId, order.state);

        uint256 quantity = order.quantity;
        if (cartonIds.length != quantity) revert WrongCartonCount(quantity, cartonIds.length);

        address origin;
        for (uint256 i; i < quantity; ++i) {
            uint256 cartonId = cartonIds[i];
            Carton storage carton = _getCarton(cartonId);
            if (carton.owner != msg.sender) revert CartonNotOwned(cartonId, msg.sender);
            if (carton.state != CartonState.InStock) {
                revert InvalidCartonState(cartonId, carton.state);
            }
            if (i == 0) {
                origin = carton.origin;
            } else if (carton.origin != origin) {
                revert CartonsDifferentOrigin(cartonId);
            }
            carton.state = CartonState.Reserved;
            order.cartonIds.push(cartonId);
        }

        order.origin = origin;
        order.state = OrderState.Accepted;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_ACCEPTED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds, origin)
        );
    }

    /// @notice Sender releases an Accepted order for pickup.
    function releaseToTransporter(uint256 orderId) external {
        Order storage order = _getOrder(orderId);
        if (order.sender != msg.sender) revert NotOrderSender(orderId, msg.sender);
        _requireParties(order);
        if (order.state != OrderState.Accepted) revert InvalidOrderState(orderId, order.state);

        order.state = OrderState.ReadyForPickup;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_READY_FOR_PICKUP,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    /// @notice Transporter declines an Accepted or ReadyForPickup order. Cartons return InStock.
    function declineTransport(uint256 orderId) external onlyRole(Role.Transporter) {
        Order storage order = _getOrder(orderId);
        if (order.transporter != msg.sender) revert NotOrderTransporter(orderId, msg.sender);
        if (
            order.state != OrderState.Accepted && order.state != OrderState.ReadyForPickup
        ) {
            revert InvalidOrderState(orderId, order.state);
        }

        order.state = OrderState.Cancelled;
        uint256[] memory cartonIds = order.cartonIds;
        for (uint256 i; i < cartonIds.length; ++i) {
            cartons[cartonIds[i]].state = CartonState.InStock;
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_TRANSPORT_DECLINED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds)
        );
    }

    /// @notice Transporter confirms pickup. Order and cartons go InTransit.
    function confirmPickup(uint256 orderId) external onlyRole(Role.Transporter) {
        Order storage order = _getOrder(orderId);
        if (order.transporter != msg.sender) revert NotOrderTransporter(orderId, msg.sender);
        _requireParties(order);
        if (order.state != OrderState.ReadyForPickup) {
            revert InvalidOrderState(orderId, order.state);
        }

        order.state = OrderState.InTransit;
        uint256[] memory cartonIds = order.cartonIds;
        for (uint256 i; i < cartonIds.length; ++i) {
            cartons[cartonIds[i]].state = CartonState.InTransit;
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_PICKED_UP,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds)
        );
    }

    /// @notice Transporter adds a logistic step while the order is InTransit.
    function addStep(
        uint256 orderId,
        string calldata stepType,
        string calldata place
    ) external onlyRole(Role.Transporter) {
        Order storage order = _getOrder(orderId);
        if (order.transporter != msg.sender) revert NotOrderTransporter(orderId, msg.sender);
        if (order.state != OrderState.InTransit) {
            revert InvalidOrderState(orderId, order.state);
        }
        if (bytes(stepType).length > 64) revert StepTypeTooLong(bytes(stepType).length);
        if (bytes(place).length > 64) revert PlaceTooLong(bytes(place).length);

        emit History(
            0,
            orderId,
            0,
            ACTION_STEP_ADDED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(stepType, place)
        );
    }

    /// @notice Transporter confirms delivery. Order goes AwaitingReception.
    function confirmDelivery(uint256 orderId) external onlyRole(Role.Transporter) {
        Order storage order = _getOrder(orderId);
        if (order.transporter != msg.sender) revert NotOrderTransporter(orderId, msg.sender);
        _requireParties(order);
        if (order.state != OrderState.InTransit) {
            revert InvalidOrderState(orderId, order.state);
        }

        order.state = OrderState.AwaitingReception;

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_AWAITING_RECEPTION,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(order.cartonIds)
        );
    }

    /// @notice Buyer confirms reception. Cartons become owned by the buyer, InStock and activated.
    function confirmReception(uint256 orderId) external onlyRole(Role.Seller) {
        Order storage order = _getOrder(orderId);
        if (order.buyer != msg.sender) revert NotOrderBuyer(orderId, msg.sender);
        _requireParties(order);
        if (order.state != OrderState.AwaitingReception) {
            revert InvalidOrderState(orderId, order.state);
        }

        order.state = OrderState.Completed;
        uint256[] memory cartonIds = order.cartonIds;
        for (uint256 i; i < cartonIds.length; ++i) {
            Carton storage carton = cartons[cartonIds[i]];
            carton.owner = msg.sender;
            carton.state = CartonState.InStock;
            carton.activated = true;
            bytes32[] storage hashes = carton.unitHashes;
            for (uint256 j; j < hashes.length; ++j) {
                units[hashes[j]].owner = msg.sender;
            }
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_COMPLETED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds)
        );
    }

    /// @notice A party reports a problem. Order becomes Disputed, cartons Blocked.
    function reportProblem(uint256 orderId, bytes32 reasonHash) external {
        Order storage order = _getOrder(orderId);
        bool isSender = msg.sender == order.sender && _isSenderRole(msg.sender);
        bool isTransporter =
            msg.sender == order.transporter && roles[msg.sender] == Role.Transporter;
        bool isBuyer = msg.sender == order.buyer && roles[msg.sender] == Role.Seller;
        if (!isSender && !isTransporter && !isBuyer) revert NotOrderParty(orderId, msg.sender);

        OrderState state = order.state;
        if (
            state != OrderState.ReadyForPickup &&
            state != OrderState.InTransit &&
            state != OrderState.AwaitingReception
        ) {
            revert InvalidOrderState(orderId, state);
        }

        order.previousState = state;
        order.state = OrderState.Disputed;
        uint256[] memory cartonIds = order.cartonIds;
        for (uint256 i; i < cartonIds.length; ++i) {
            cartons[cartonIds[i]].state = CartonState.Blocked;
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_PROBLEM_REPORTED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds, reasonHash)
        );
    }

    /// @notice Origin cooperative resolves a dispute.
    /// @param resume true restores the previous order and carton states; false cancels both.
    function resolveProblem(uint256 orderId, bool resume) external onlyRole(Role.Cooperative) {
        Order storage order = _getOrder(orderId);
        if (order.origin != msg.sender) revert NotOriginCooperative(orderId, msg.sender);
        if (order.state != OrderState.Disputed) {
            revert InvalidOrderState(orderId, order.state);
        }

        uint256[] memory cartonIds = order.cartonIds;
        if (resume) {
            OrderState previous = order.previousState;
            order.state = previous;
            CartonState cartonState = _cartonStateForOrderState(previous);
            for (uint256 i; i < cartonIds.length; ++i) {
                cartons[cartonIds[i]].state = cartonState;
            }
        } else {
            order.state = OrderState.Cancelled;
            for (uint256 i; i < cartonIds.length; ++i) {
                cartons[cartonIds[i]].state = CartonState.Cancelled;
            }
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_PROBLEM_RESOLVED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds, resume)
        );
    }

    /// @notice Admin cancels a stuck order when a party was removed.
    /// @dev Works only if the sender, buyer, transporter, or the origin cooperative
    ///      (when cartons are assigned) was removed. Completed, Rejected and Cancelled
    ///      orders are refused. Before pickup cartons return InStock; after pickup
    ///      (InTransit, AwaitingReception) or when Disputed cartons become Cancelled.
    function forceCancelOrder(uint256 orderId) external onlyOwner {
        Order storage order = _getOrder(orderId);
        OrderState state = order.state;
        if (
            state == OrderState.Completed ||
            state == OrderState.Rejected ||
            state == OrderState.Cancelled
        ) {
            revert InvalidOrderState(orderId, state);
        }

        uint256[] memory cartonIds = order.cartonIds;
        bool removed = !_isSenderRole(order.sender) ||
            roles[order.buyer] != Role.Seller ||
            roles[order.transporter] != Role.Transporter ||
            (cartonIds.length > 0 && roles[order.origin] != Role.Cooperative);
        if (!removed) revert NoRemovedParty(orderId);

        bool cartonsCancelled = state == OrderState.Disputed ||
            state == OrderState.InTransit ||
            state == OrderState.AwaitingReception;
        order.state = OrderState.Cancelled;
        CartonState newCartonState = cartonsCancelled
            ? CartonState.Cancelled
            : CartonState.InStock;
        for (uint256 i; i < cartonIds.length; ++i) {
            cartons[cartonIds[i]].state = newCartonState;
        }

        emit History(
            0,
            orderId,
            0,
            ACTION_ORDER_FORCE_CANCELLED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(cartonIds, cartonsCancelled)
        );
    }

    // ---------------------------------------------------------------------
    // Seller: cartons and units
    // ---------------------------------------------------------------------

    /// @notice Seller opens a received (activated, InStock) carton it owns.
    function openCarton(uint256 cartonId) external onlyRole(Role.Seller) {
        Carton storage carton = _getCarton(cartonId);
        if (carton.owner != msg.sender) revert CartonNotOwned(cartonId, msg.sender);
        if (carton.state != CartonState.InStock) revert InvalidCartonState(cartonId, carton.state);
        if (!carton.activated) revert CartonNotActivated(cartonId);

        carton.state = CartonState.Opened;
        bytes32[] storage hashes = carton.unitHashes;
        for (uint256 i; i < hashes.length; ++i) {
            units[hashes[i]].owner = msg.sender;
        }

        emit History(
            cartonId,
            0,
            0,
            ACTION_CARTON_OPENED,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    /// @notice Offer a loose, unsold unit to another approved seller.
    function offerUnit(bytes32 codeHash, address to) external onlyRole(Role.Seller) {
        Unit storage unit = _getUnit(codeHash);
        if (unit.owner != msg.sender) revert UnitNotOwned(codeHash, msg.sender);
        Carton storage carton = cartons[unit.cartonId];
        if (carton.state != CartonState.Opened) revert CartonNotOpened(carton.id);
        if (unit.sold) revert UnitAlreadySold(codeHash);
        if (unit.offeredTo != address(0)) revert OfferPending(codeHash);
        if (to == msg.sender) revert CannotOfferToSelf();
        if (roles[to] != Role.Seller) revert InvalidRecipient(to);

        unit.offeredTo = to;

        emit History(
            unit.cartonId,
            0,
            codeHash,
            ACTION_UNIT_OFFERED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(to)
        );
    }

    /// @notice Owner cancels a pending unit offer.
    function cancelOffer(bytes32 codeHash) external onlyRole(Role.Seller) {
        Unit storage unit = _getUnit(codeHash);
        if (unit.owner != msg.sender) revert UnitNotOwned(codeHash, msg.sender);
        if (unit.offeredTo == address(0)) revert NoOffer(codeHash);

        unit.offeredTo = address(0);

        emit History(
            unit.cartonId,
            0,
            codeHash,
            ACTION_UNIT_OFFER_CANCELLED,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    /// @notice Offered seller accepts the unit. Ownership changes now.
    function acceptUnit(bytes32 codeHash) external onlyRole(Role.Seller) {
        Unit storage unit = _getUnit(codeHash);
        if (unit.offeredTo == address(0)) revert NoOffer(codeHash);
        if (unit.offeredTo != msg.sender) revert NotOfferedTo(codeHash, msg.sender);

        address from = unit.owner;
        unit.owner = msg.sender;
        unit.offeredTo = address(0);

        emit History(
            unit.cartonId,
            0,
            codeHash,
            ACTION_UNIT_ACCEPTED,
            msg.sender,
            uint64(block.timestamp),
            abi.encode(from, msg.sender)
        );
    }

    /// @notice Mark a loose unit as sold. It cannot be sold twice and cannot have a pending offer.
    function markSold(bytes32 codeHash) external onlyRole(Role.Seller) {
        Unit storage unit = _getUnit(codeHash);
        if (unit.owner != msg.sender) revert UnitNotOwned(codeHash, msg.sender);
        Carton storage carton = cartons[unit.cartonId];
        if (carton.state != CartonState.Opened) revert CartonNotOpened(carton.id);
        if (unit.sold) revert UnitAlreadySold(codeHash);
        if (unit.offeredTo != address(0)) revert OfferPending(codeHash);

        unit.sold = true;

        emit History(
            unit.cartonId,
            0,
            codeHash,
            ACTION_UNIT_SOLD,
            msg.sender,
            uint64(block.timestamp),
            ""
        );
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getRole(address account) external view returns (Role) {
        return roles[account];
    }

    function getCarton(uint256 cartonId) external view returns (Carton memory) {
        return _getCarton(cartonId);
    }

    function getCartonUnits(uint256 cartonId) external view returns (bytes32[] memory) {
        return _getCarton(cartonId).unitHashes;
    }

    function getOrder(uint256 orderId) external view returns (Order memory) {
        return _getOrder(orderId);
    }

    function getOrderCartons(uint256 orderId) external view returns (uint256[] memory) {
        return _getOrder(orderId).cartonIds;
    }
}

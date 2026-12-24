// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {Traceability} from "../src/Traceability.sol";

/// @dev Reads the shared test vector used by Rust (backend/src/codes.rs) and checks
///      that Solidity keccak256 of the normalized code gives the same hash.
contract HashVectorTest is Test {
    function test_sharedCodeHashVector() public {
        string memory json = vm.readFile("test/vectors/code_hash_vector.json");
        string memory code = vm.parseJsonString(json, ".normalized_code");
        bytes32 expected = vm.parseJsonBytes32(json, ".hash");

        assertEq(keccak256(bytes(code)), expected);
    }

    function test_contractAcceptsVectorHashAsUnitHash() public {
        string memory json = vm.readFile("test/vectors/code_hash_vector.json");
        string memory code = vm.parseJsonString(json, ".normalized_code");
        bytes32 hash = keccak256(bytes(code));

        address admin = makeAddr("admin");
        address coop = makeAddr("coop");
        Traceability t = new Traceability(admin);
        vm.prank(admin);
        t.setActor(coop, Traceability.Role.Cooperative);

        bytes32[] memory unitHashes = new bytes32[](1);
        unitHashes[0] = hash;
        vm.prank(coop);
        uint256 cartonId = t.createCarton(keccak256("product"), unitHashes);
        assertEq(t.getCartonUnits(cartonId)[0], hash);
    }
}

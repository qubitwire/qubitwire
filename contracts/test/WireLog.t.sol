// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {WireLog} from "../src/WireLog.sol";

contract WireLogTest is Test {
    WireLog wl;
    address writer = address(0xA11CE);

    function setUp() public {
        wl = new WireLog(writer);
    }

    function test_recordStoresWithBlockTime() public {
        vm.warp(1_796_000_000);
        vm.prank(writer);
        uint256 id = wl.record("IONQ", true, 31_30000000, keccak256("x"));
        WireLog.Call memory c = wl.get(id);
        assertEq(c.ticker, bytes8("IONQ"));
        assertTrue(c.buy);
        assertEq(c.priceE8, 31_30000000);
        assertEq(c.at, 1_796_000_000);
        assertEq(c.evidence, keccak256("x"));
        assertEq(wl.count(), 1);
    }

    function testFuzz_onlyWriter(address other) public {
        vm.assume(other != writer);
        vm.prank(other);
        vm.expectRevert(WireLog.NotWriter.selector);
        wl.record("IONQ", true, 1, keccak256("x"));
    }

    function test_rejectsEmptyFields() public {
        vm.startPrank(writer);
        vm.expectRevert(WireLog.Empty.selector);
        wl.record(bytes8(0), true, 1, keccak256("x"));
        vm.expectRevert(WireLog.Empty.selector);
        wl.record("IONQ", true, 0, keccak256("x"));
        vm.expectRevert(WireLog.Empty.selector);
        wl.record("IONQ", true, 1, bytes32(0));
    }

    function test_rejectsZeroWriter() public {
        vm.expectRevert(WireLog.Empty.selector);
        new WireLog(address(0));
    }

    function test_takesNoFunds() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(wl).call{value: 1}("");
        assertFalse(ok);
    }
}

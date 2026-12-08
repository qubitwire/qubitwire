// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {WireLog} from "../src/WireLog.sol";

contract Deploy is Script {
    function run() external returns (WireLog log) {
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address writer = vm.envAddress("WRITER");
        vm.startBroadcast(key);
        log = new WireLog(writer);
        vm.stopBroadcast();
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title WireLog
/// @notice Append-only record of Qubitwire's calls. One writer, fixed at deploy.
///         Entries cannot be edited or removed, and there is no owner and no upgrade path.
///         The block timestamp is the proof that a call existed before the price moved or did not.
/// @dev Holds no funds and accepts none.
contract WireLog {
    struct Call {
        bytes8 ticker;
        bool buy;
        uint64 priceE8; // token mid price in USD at the time of the call, 8 decimals
        uint64 at;
        bytes32 evidence; // keccak256 of the call's published preimage
    }

    address public immutable writer;
    Call[] private _calls;

    event Recorded(uint256 indexed id, bytes8 indexed ticker, bool buy, uint64 priceE8, bytes32 evidence);

    error NotWriter();
    error Empty();

    constructor(address writer_) {
        if (writer_ == address(0)) revert Empty();
        writer = writer_;
    }

    function record(bytes8 ticker, bool buy, uint64 priceE8, bytes32 evidence) external returns (uint256 id) {
        if (msg.sender != writer) revert NotWriter();
        if (ticker == bytes8(0) || priceE8 == 0 || evidence == bytes32(0)) revert Empty();
        id = _calls.length;
        _calls.push(Call(ticker, buy, priceE8, uint64(block.timestamp), evidence));
        emit Recorded(id, ticker, buy, priceE8, evidence);
    }

    function count() external view returns (uint256) {
        return _calls.length;
    }

    function get(uint256 id) external view returns (Call memory) {
        return _calls[id];
    }
}

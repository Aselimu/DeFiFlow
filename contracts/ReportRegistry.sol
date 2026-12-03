// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

contract ReportRegistry {
    event ReportRecorded(address indexed owner, bytes32 indexed reportHash,
                         bytes32 indexed planHash, uint256 timestamp);

    function recordReport(bytes32 reportHash, bytes32 planHash) external {
        _record(reportHash, planHash);
    }

    function _record(bytes32 reportHash, bytes32 planHash) internal {
        require(reportHash != bytes32(0) && planHash != bytes32(0), "Empty hash");
        emit ReportRecorded(msg.sender, reportHash, planHash, block.timestamp);
    }
}

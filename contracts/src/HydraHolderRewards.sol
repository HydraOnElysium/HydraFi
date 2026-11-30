// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IHolderFeeVault {
    function holderFeeRecipient() external view returns (address);
}

/// @notice Separate escrow for the vault's holder fee stream, not depositor assets.
/// @dev The owner publishes allocations. Proofs authenticate the published allocation,
/// not the truth of its historical balances. Independent snapshot verification is required.
/// Active epochs cannot be edited, cancelled, expired or swept by the owner.
contract HydraHolderRewards is Ownable2Step, ReentrancyGuard {
    address public immutable vault;
    address public immutable holderToken;
    uint256 public immutable publicationDelay;
    uint256 public nextEpochId = 1;
    uint256 public totalFunded;
    uint256 public totalPaid;
    uint256 public totalReserved;

    struct Epoch {
        bytes32 root;
        bytes32 snapshotHash;
        bytes32 manifestHash;
        uint256 snapshotBlock;
        uint256 amount;
        uint256 paid;
        uint256 claimableAt;
        bool cancelled;
    }

    mapping(uint256 => Epoch) public epochs;
    mapping(uint256 => mapping(address => bool)) public claimed;

    error InvalidConfiguration();
    error InvalidEpoch();
    error InvalidProof();
    error NotClaimable();
    error AlreadyClaimed();
    error InsufficientFunding();
    error PaymentFailed();
    error UnauthorizedFunding();

    event Funded(uint256 hype);
    event EpochPublished(
        uint256 indexed epochId, bytes32 root, uint256 amount,
        uint256 snapshotBlock, bytes32 snapshotHash, bytes32 manifestHash, uint256 claimableAt
    );
    event EpochCancelled(uint256 indexed epochId);
    event Claimed(uint256 indexed epochId, address indexed account, uint256 hype);

    constructor(address owner_, address vault_, address token_, uint256 delay_) Ownable(owner_) {
        if (
            vault_ == address(0) || token_ == address(0) || vault_ == token_ ||
            vault_ == address(this) || token_ == address(this) ||
            delay_ < 1 hours || delay_ > 7 days
        ) revert InvalidConfiguration();
        // Predicted addresses permit deploying the escrow before its immutable vault.
        vault = vault_;
        holderToken = token_;
        publicationDelay = delay_;
    }

    receive() external payable {
        if (msg.sender != vault || msg.value == 0) revert UnauthorizedFunding();
        totalFunded += msg.value;
        emit Funded(msg.value);
    }

    function unallocatedHype() public view returns (uint256) {
        return totalFunded - totalPaid - totalReserved;
    }

    function publishEpoch(
        bytes32 root, uint256 amount, uint256 snapshotBlock,
        bytes32 snapshotHash, bytes32 manifestHash
    ) external onlyOwner nonReentrant returns (uint256 id) {
        if (
            root == bytes32(0) || amount == 0 || snapshotBlock == 0 ||
            snapshotHash == bytes32(0) || manifestHash == bytes32(0)
        ) revert InvalidEpoch();
        if (
            vault.code.length == 0 || holderToken.code.length == 0 ||
            IHolderFeeVault(vault).holderFeeRecipient() != address(this)
        ) revert InvalidConfiguration();
        if (amount > unallocatedHype()) revert InsufficientFunding();
        id = nextEpochId++;
        uint256 claimableAt = block.timestamp + publicationDelay;
        epochs[id] = Epoch(root, snapshotHash, manifestHash, snapshotBlock, amount, 0, claimableAt, false);
        totalReserved += amount;
        emit EpochPublished(id, root, amount, snapshotBlock, snapshotHash, manifestHash, claimableAt);
    }

    /// @notice Only a still pending publication can be cancelled for correction.
    function cancelEpoch(uint256 id) external onlyOwner nonReentrant {
        Epoch storage epoch = epochs[id];
        if (epoch.root == bytes32(0) || epoch.cancelled) revert InvalidEpoch();
        if (block.timestamp >= epoch.claimableAt) revert NotClaimable();
        epoch.cancelled = true;
        totalReserved -= epoch.amount;
        emit EpochCancelled(id);
    }

    /// @notice Anyone may pay the execution gas. The payment always goes to account.
    function claim(uint256 id, address account, uint256 amount, bytes32[] calldata proof)
        external nonReentrant
    {
        Epoch storage epoch = epochs[id];
        if (epoch.root == bytes32(0) || epoch.cancelled) revert InvalidEpoch();
        if (block.timestamp < epoch.claimableAt) revert NotClaimable();
        if (claimed[id][account]) revert AlreadyClaimed();
        if (account == address(0) || account == address(this) || amount == 0 || proof.length > 64) {
            revert InvalidProof();
        }
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(
            block.chainid, address(this), holderToken, id, account, amount
        ))));
        if (!MerkleProof.verifyCalldata(proof, epoch.root, leaf)) revert InvalidProof();
        // A malformed owner publication cannot spend another epoch's allocation.
        if (amount > epoch.amount - epoch.paid) revert InsufficientFunding();
        claimed[id][account] = true;
        epoch.paid += amount;
        totalReserved -= amount;
        totalPaid += amount;
        (bool ok,) = account.call{value: amount}("");
        if (!ok) revert PaymentFailed();
        emit Claimed(id, account, amount);
    }
}

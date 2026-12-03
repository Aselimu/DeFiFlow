// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "./ReportRegistry.sol";

/// The parts of Aave v3's Pool this contract uses.
interface IAavePool {
    function getUserAccountData(address user) external view returns (
        uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase,
        uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor);
    function repay(address asset, uint256 amount, uint256 rateMode, address onBehalfOf) external returns (uint256);
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
}

interface IERC20 {
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IWAVAX is IERC20 {
    function deposit() external payable;
}

/// Testnet, unaudited. Protects a loan that stays in Aave v3 on Fuji. This contract never holds the loan or its
/// collateral, and has no permission over them. The owner locks a reserve here and approves rules. Anyone may then
/// trigger a matching rule, and the reserve can only go to the owner's own Aave loan or back to the owner.
contract AaveGuard is ReportRegistry {
    enum Action { Repay, AddCollateral }

    /// Applies while hfMin <= health factor < hfMax, as Aave reports it (18 decimals).
    /// amount is in USDC (6 decimals) for Repay and in AVAX (18 decimals) for AddCollateral.
    struct Rule {
        uint128 hfMin;
        uint128 hfMax;
        uint128 amount;
        Action action;
    }

    struct Guard {
        uint256 reserveUsdc;
        uint256 reserveAvax;
        bytes32 planHash;
    }

    IAavePool public constant POOL = IAavePool(0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40);
    IERC20 public constant USDC = IERC20(0x5425890298aed601595a70AB815c96711a31Bc65);
    IWAVAX public constant WAVAX = IWAVAX(0xd00ae08403B9bbb9124bB305C09058E32C39A48c);
    uint256 public constant MAX_RULES = 8;
    uint256 private constant VARIABLE_RATE = 2;

    mapping(address => Guard) private guards;
    mapping(address => Rule[]) private rules;

    event Approved(address indexed owner, bytes32 indexed planHash, uint256 reserveUsdc, uint256 reserveAvax);
    event Protected(address indexed owner, bytes32 indexed planHash, Action action, uint256 amount,
                    uint256 hfBefore, uint256 hfAfter);
    event Withdrawn(address indexed owner, uint256 usdc, uint256 avax);

    error PlanExists();
    error NoPlan();
    error NoLoan();
    error InvalidRule();
    error BudgetExceeded(uint256 requested, uint256 available);
    error NoRuleMatches(uint256 healthFactor);
    error NotImproved(uint256 hfBefore, uint256 hfAfter);
    error TransferFailed();

    /// Locks msg.value AVAX and reserveUsdc USDC (approved before) as the hard limit on what protection can spend.
    function approvePlan(uint256 reserveUsdc, Rule[] calldata plan, bytes32 reportHash, bytes32 planHash)
        external payable
    {
        if (guards[msg.sender].planHash != bytes32(0)) revert PlanExists();
        if (plan.length == 0 || plan.length > MAX_RULES) revert InvalidRule();
        (, uint256 debt) = _loan(msg.sender);
        if (debt == 0) revert NoLoan();
        for (uint256 i; i < plan.length; ++i) {
            if (plan[i].hfMin >= plan[i].hfMax || plan[i].amount == 0) revert InvalidRule();
            uint256 limit = plan[i].action == Action.Repay ? reserveUsdc : msg.value;
            if (plan[i].amount > limit) revert BudgetExceeded(plan[i].amount, limit);
            rules[msg.sender].push(plan[i]);
        }
        guards[msg.sender] = Guard(reserveUsdc, msg.value, planHash);
        _record(reportHash, planHash);
        emit Approved(msg.sender, planHash, reserveUsdc, msg.value);
        if (reserveUsdc > 0 && !USDC.transferFrom(msg.sender, address(this), reserveUsdc)) revert TransferFailed();
    }

    /// Runs the first approved rule that matches. The caller chooses neither action nor amount.
    function protect(address owner) external {
        Guard storage g = guards[owner];
        if (g.planHash == bytes32(0)) revert NoPlan();
        (uint256 hfBefore, uint256 debt) = _loan(owner);
        if (debt == 0) revert NoLoan();
        Rule[] storage plan = rules[owner];
        for (uint256 i; i < plan.length; ++i) {
            Rule memory rule = plan[i];
            if (hfBefore < rule.hfMin || hfBefore >= rule.hfMax) continue;
            uint256 spent = rule.amount;
            // The reserve is reduced before any external call.
            if (rule.action == Action.Repay) {
                if (spent > g.reserveUsdc) revert BudgetExceeded(spent, g.reserveUsdc);
                g.reserveUsdc -= spent;
                USDC.approve(address(POOL), spent);
                uint256 paid = POOL.repay(address(USDC), spent, VARIABLE_RATE, owner);
                if (paid < spent) {
                    // The USDC debt was smaller than the rule. The rest stays in the owner's reserve.
                    USDC.approve(address(POOL), 0);
                    g.reserveUsdc += spent - paid;
                    spent = paid;
                }
            } else {
                if (spent > g.reserveAvax) revert BudgetExceeded(spent, g.reserveAvax);
                g.reserveAvax -= spent;
                WAVAX.deposit{value: spent}();
                WAVAX.approve(address(POOL), spent);
                POOL.supply(address(WAVAX), spent, owner, 0);
            }
            (uint256 hfAfter,) = _loan(owner);
            // For example, supplied AVAX does nothing when the owner switched it off as collateral.
            if (hfAfter <= hfBefore) revert NotImproved(hfBefore, hfAfter);
            emit Protected(owner, g.planHash, rule.action, spent, hfBefore, hfAfter);
            return;
        }
        revert NoRuleMatches(hfBefore);
    }

    /// Ends the plan and returns the whole remaining reserve. The Aave loan is not touched.
    function withdraw() external {
        Guard memory g = guards[msg.sender];
        if (g.planHash == bytes32(0)) revert NoPlan();
        delete guards[msg.sender];
        delete rules[msg.sender];
        emit Withdrawn(msg.sender, g.reserveUsdc, g.reserveAvax);
        if (g.reserveUsdc > 0 && !USDC.transfer(msg.sender, g.reserveUsdc)) revert TransferFailed();
        if (g.reserveAvax > 0) {
            (bool ok,) = msg.sender.call{value: g.reserveAvax}("");
            if (!ok) revert TransferFailed();
        }
    }

    function getGuard(address owner) external view returns (Guard memory) {
        return guards[owner];
    }

    function getRules(address owner) external view returns (Rule[] memory) {
        return rules[owner];
    }

    function _loan(address owner) private view returns (uint256 healthFactor, uint256 debt) {
        (, debt,,,, healthFactor) = POOL.getUserAccountData(owner);
    }
}

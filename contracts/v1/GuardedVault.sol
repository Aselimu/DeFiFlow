// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "./ReportRegistry.sol";

/// Testnet demo, unaudited. Native AVAX backs a loan in tUSD, a worthless test token that
/// this contract issues. Each owner sets the test price of their own position only.
/// The owner approves rules and locks a reserve. Anyone may then trigger a matching rule,
/// and the locked reserve is the hard limit on what protection can ever spend.
contract GuardedVault is ReportRegistry {
    enum Action { Repay, AddCollateral }

    /// Applies while hfMin <= health factor < hfMax. All values use 18 decimals.
    struct Rule {
        uint128 hfMin;
        uint128 hfMax;
        uint128 amount;
        Action action;
    }

    struct Position {
        uint256 collateral;
        uint256 debt;
        uint256 price;
        uint256 reserveUsd;
        uint256 reserveAvax;
        bytes32 planHash;
    }

    string public constant name = "DeFiFlow Test USD";
    string public constant symbol = "tUSD";
    uint8 public constant decimals = 18;
    uint256 public constant INITIAL_PRICE = 15e18;
    uint256 public constant TARGET_HF = 1.05e18;
    uint256 public constant LIQUIDATION_THRESHOLD_PCT = 75;
    uint256 public constant MAX_RULES = 8;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => Position) private positions;
    mapping(address => Rule[]) private rules;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Opened(address indexed owner, bytes32 indexed planHash, uint256 collateral, uint256 debt,
                 uint256 reserveUsd, uint256 reserveAvax);
    event TestPriceSet(address indexed owner, uint256 price, uint256 healthFactor);
    event Protected(address indexed owner, bytes32 indexed planHash, Action action, uint256 amount,
                    uint256 hfBefore, uint256 hfAfter);
    event Closed(address indexed owner, uint256 avaxReturned);

    error PositionExists();
    error NoPosition();
    error InvalidAmount();
    error InvalidRule();
    error UnsafeLoan();
    error BudgetExceeded(uint256 requested, uint256 available);
    error NoRuleMatches(uint256 healthFactor);
    error InsufficientBalance();
    error TransferFailed();

    /// msg.value = collateral + reserveAvax. reserveUsd is held back from the borrowed tUSD.
    function open(uint256 borrow, uint256 reserveUsd, uint256 reserveAvax, Rule[] calldata plan,
                  bytes32 reportHash, bytes32 planHash) external payable {
        if (positions[msg.sender].debt != 0) revert PositionExists();
        if (borrow == 0 || reserveUsd > borrow || msg.value <= reserveAvax) revert InvalidAmount();
        if (plan.length == 0 || plan.length > MAX_RULES) revert InvalidRule();
        uint256 collateral = msg.value - reserveAvax;
        if (_health(collateral, INITIAL_PRICE, borrow) < TARGET_HF) revert UnsafeLoan();

        delete rules[msg.sender];
        for (uint256 i; i < plan.length; ++i) {
            if (plan[i].hfMin >= plan[i].hfMax || plan[i].amount == 0) revert InvalidRule();
            uint256 limit = plan[i].action == Action.Repay ? reserveUsd : reserveAvax;
            if (plan[i].amount > limit) revert BudgetExceeded(plan[i].amount, limit);
            rules[msg.sender].push(plan[i]);
        }
        positions[msg.sender] = Position(collateral, borrow, INITIAL_PRICE, reserveUsd, reserveAvax, planHash);
        _mint(msg.sender, borrow - reserveUsd);
        _mint(address(this), reserveUsd);
        _record(reportHash, planHash);
        emit Opened(msg.sender, planHash, collateral, borrow, reserveUsd, reserveAvax);
    }

    /// Demo control: changes the price used for the caller's own position.
    function setTestPrice(uint256 price) external {
        Position storage p = _position(msg.sender);
        if (price == 0 || price > 1_000_000e18) revert InvalidAmount();
        p.price = price;
        emit TestPriceSet(msg.sender, price, healthFactor(msg.sender));
    }

    /// Runs the first approved rule that matches. The caller chooses neither action nor amount.
    function protect(address owner) external {
        Position storage p = _position(owner);
        uint256 hfBefore = healthFactor(owner);
        Rule[] storage plan = rules[owner];
        for (uint256 i; i < plan.length; ++i) {
            Rule memory rule = plan[i];
            if (hfBefore < rule.hfMin || hfBefore >= rule.hfMax) continue;
            uint256 amount = rule.amount;
            if (rule.action == Action.Repay) {
                if (amount > p.debt) amount = p.debt;
                if (amount > p.reserveUsd) revert BudgetExceeded(amount, p.reserveUsd);
                // A position always keeps some debt, so it stays open until its owner closes it.
                if (amount == p.debt) revert InvalidAmount();
                p.reserveUsd -= amount;
                p.debt -= amount;
                _burn(address(this), amount);
            } else {
                if (amount > p.reserveAvax) revert BudgetExceeded(amount, p.reserveAvax);
                p.reserveAvax -= amount;
                p.collateral += amount;
            }
            emit Protected(owner, p.planHash, rule.action, amount, hfBefore, healthFactor(owner));
            return;
        }
        revert NoRuleMatches(hfBefore);
    }

    /// Repays the remaining debt from the reserve, then the caller's tUSD, and returns all AVAX.
    function close() external {
        Position memory p = _position(msg.sender);
        delete positions[msg.sender];
        delete rules[msg.sender];
        uint256 fromReserve = p.reserveUsd < p.debt ? p.reserveUsd : p.debt;
        _burn(address(this), fromReserve);
        _burn(msg.sender, p.debt - fromReserve);
        if (p.reserveUsd > fromReserve) _transfer(address(this), msg.sender, p.reserveUsd - fromReserve);
        uint256 avax = p.collateral + p.reserveAvax;
        emit Closed(msg.sender, avax);
        (bool ok,) = msg.sender.call{value: avax}("");
        if (!ok) revert TransferFailed();
    }

    function getPosition(address owner) external view returns (Position memory) {
        return positions[owner];
    }

    function getRules(address owner) external view returns (Rule[] memory) {
        return rules[owner];
    }

    function healthFactor(address owner) public view returns (uint256) {
        Position storage p = _position(owner);
        return _health(p.collateral, p.price, p.debt);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed < value) revert InsufficientBalance();
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - value;
        _transfer(from, to, value);
        return true;
    }

    function _position(address owner) private view returns (Position storage p) {
        p = positions[owner];
        if (p.debt == 0) revert NoPosition();
    }

    function _health(uint256 collateral, uint256 price, uint256 debt) private pure returns (uint256) {
        return collateral * price * LIQUIDATION_THRESHOLD_PCT / 100 / debt;
    }

    function _mint(address to, uint256 value) private {
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function _burn(address from, uint256 value) private {
        if (balanceOf[from] < value) revert InsufficientBalance();
        balanceOf[from] -= value;
        totalSupply -= value;
        emit Transfer(from, address(0), value);
    }

    function _transfer(address from, address to, uint256 value) private {
        // tUSD held by this contract is always somebody's reserve, so it accepts no deposits.
        if (to == address(0) || to == address(this)) revert InvalidAmount();
        if (balanceOf[from] < value) revert InsufficientBalance();
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

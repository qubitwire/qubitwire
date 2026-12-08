// Builds the Uniswap v3 transactions the terminal asks a wallet to sign. Shared with the tests.
import { parseAbi, encodeFunctionData, encodePacked } from 'viem';

export const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
export const ROUTER_ABI = parseAbi([
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256)',
  'function exactInput((bytes path, address recipient, uint256 amountIn, uint256 amountOutMinimum)) payable returns (uint256)',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[])',
]);
export const APPROVE_ABI = parseAbi(['function approve(address spender, uint256 amount) returns (bool)']);
export const hexv = (n) => `0x${BigInt(n).toString(16)}`;

export const approveCall = (token, spender, amount) => ({ to: token, data: encodeFunctionData({ abi: APPROVE_ABI, functionName: 'approve', args: [spender, BigInt(amount)] }), value: '0x0' });

/** One swap as a SwapRouter02 multicall: exactInputSingle or a two-hop exactInput, plus unwrapWETH9 when paying out ETH. */
export function swapCall(d, user, slipBps) {
  const r = d.route;
  const amountIn = BigInt(r.amountIn);
  const minOut = (BigInt(r.amountOut) * BigInt(1e4 - slipBps)) / 10000n;
  const recipient = r.unwrap ? ADDRESS_THIS : user;
  const swap = r.tokens.length === 2
    ? encodeFunctionData({ abi: ROUTER_ABI, functionName: 'exactInputSingle', args: [{ tokenIn: r.tokens[0], tokenOut: r.tokens[1], fee: r.fees[0], recipient, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }] })
    : encodeFunctionData({ abi: ROUTER_ABI, functionName: 'exactInput', args: [{ path: encodePacked(['address', 'uint24', 'address', 'uint24', 'address'], [r.tokens[0], r.fees[0], r.tokens[1], r.fees[1], r.tokens[2]]), recipient, amountIn, amountOutMinimum: minOut }] });
  const calls = r.unwrap ? [swap, encodeFunctionData({ abi: ROUTER_ABI, functionName: 'unwrapWETH9', args: [minOut, user] })] : [swap];
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  return { to: r.router, data: encodeFunctionData({ abi: ROUTER_ABI, functionName: 'multicall', args: [deadline, calls] }), value: hexv(r.payEth ? amountIn : 0n) };
}

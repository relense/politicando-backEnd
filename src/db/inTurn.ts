/**
 * Runs queries one after another and returns their results in order, like Promise.all but
 * sequential: for several queries in one transaction, which share one connection anyway (pg
 * deprecates queueing them on it in parallel).
 */
export const inTurn = async <T extends unknown[]>(...steps: { [K in keyof T]: () => PromiseLike<T[K]> }): Promise<T> => {
  const results: unknown[] = [];
  for (const step of steps) results.push(await step());
  return results as T;
};

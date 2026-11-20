export class OperationLock {
  private owner: symbol | null = null;
  get locked(): boolean { return this.owner !== null; }
  acquire(): symbol | null {
    if (this.owner !== null) return null;
    this.owner = Symbol('local-operation'); return this.owner;
  }
  owns(token: symbol): boolean { return this.owner === token; }
  release(token: symbol): boolean {
    if (!this.owns(token)) return false;
    this.owner = null; return true;
  }
}

import { setTimeout as wait } from 'node:timers/promises';

export class Inspector {
  static async connect(port, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const [target] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          socket.onopen = resolve;
          socket.onerror = reject;
        });
        return new Inspector(socket);
      } catch {
        await wait(200);
      }
    }
    throw new Error(`No inspector on port ${port}`);
  }

  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      const request = this.pending.get(id);
      if (!request) return;
      this.pending.delete(id);
      if (error) request.reject(new Error(error.message));
      else request.resolve(result);
    };
  }

  send(method, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  }

  async exposeBrowser() {
    const { result: handler } = await this.send('Runtime.evaluate', {
      expression: `process.mainModule.require('electron').ipcMain._invokeHandlers.get('commands:perform')`,
    });
    const { internalProperties } = await this.send('Runtime.getProperties', {
      objectId: handler.objectId,
    });
    const scopes = internalProperties.find(({ name }) => name === '[[Scopes]]');
    const { result: scopeList } = await this.send('Runtime.getProperties', {
      objectId: scopes.value.objectId,
      ownProperties: true,
    });
    for (const scope of scopeList) {
      if (!scope.value?.objectId) continue;
      const { result: variables } = await this.send('Runtime.getProperties', {
        objectId: scope.value.objectId,
        ownProperties: true,
      });
      const browser = variables.find(({ value }) => value?.className === 'Browser');
      if (browser) {
        await this.send('Runtime.callFunctionOn', {
          objectId: browser.value.objectId,
          functionDeclaration: 'function () { globalThis.__browser = this; }',
        });
        return true;
      }
      const candidates = variables.filter(
        ({ value }) => value?.type === 'object' && value.objectId,
      );
      for (const { value } of candidates) {
        const { result } = await this.send('Runtime.callFunctionOn', {
          objectId: value.objectId,
          functionDeclaration: `function () {
            if (!this || !this.toRenderer || !this.eventsChannel) return false;
            globalThis.__browser = this;
            return true;
          }`,
          returnByValue: true,
        });
        if (result.value) return true;
      }
    }
    return false;
  }

  close() {
    this.socket.close();
  }
}

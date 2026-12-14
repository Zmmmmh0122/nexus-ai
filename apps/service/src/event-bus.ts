import { EventEmitter } from 'node:events';
import type { EventEnvelope } from '@nexus-ai/contracts';

export class LocalEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  publish(event: EventEnvelope): void {
    this.emitter.emit('event', event);
    this.emitter.emit(event.type, event);
  }

  subscribe(handler: (event: EventEnvelope) => void): () => void {
    this.emitter.on('event', handler);
    return () => {
      this.emitter.off('event', handler);
    };
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { timerStore } from '../src/context/timerStore.ts';

test('timerStore notifies subscribers only when values actually change', () => {
  timerStore.resetForTests();
  let notifications = 0;
  const unsub = timerStore.subscribe(() => {
    notifications++;
  });

  timerStore.setState({ timeLeft: 1500 }); // same as default 25*60 -> no-op
  assert.equal(notifications, 0);

  timerStore.setState({ timeLeft: 1499, isRunning: true });
  assert.equal(notifications, 1);
  assert.equal(timerStore.getSnapshot().timeLeft, 1499);
  assert.equal(timerStore.getSnapshot().isRunning, true);

  timerStore.setState({ timeLeft: 1499 }); // unchanged -> no-op
  assert.equal(notifications, 1);

  unsub();
  timerStore.setState({ timeLeft: 1498 });
  assert.equal(notifications, 1);
});

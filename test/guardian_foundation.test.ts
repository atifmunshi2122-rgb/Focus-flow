import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveNavTabFromLocation, VALID_NAV_TABS } from '../src/context/AppContext.tsx';
import {
  buildGuardianCapabilityRegistry,
  GUARDIAN_SECTIONS,
} from '../src/components/guardian/capabilityRegistry.ts';

test('Guardian navigation tab is registered and resolves via hash and query string', () => {
  assert.equal(VALID_NAV_TABS.includes('guardian'), true);
  assert.equal(resolveNavTabFromLocation('', '#guardian'), 'guardian');
  assert.equal(resolveNavTabFromLocation('?tab=guardian', ''), 'guardian');
});

test('Guardian module defines all 13 required sections', () => {
  const ids = GUARDIAN_SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [
    'overview',
    'devices',
    'family',
    'screen_time',
    'app_insights',
    'live_view',
    'app_control',
    'web_protection',
    'location',
    'safe_zones',
    'focus_mode',
    'activity',
    'alerts',
    'permissions',
  ]);
});

test('Capability registry accurately classifies PWA, Android, iOS, and Windows capabilities', () => {
  const regDefault = buildGuardianCapabilityRegistry({
    hasNotificationApi: true,
    notificationPermission: 'default',
    hasGeolocationApi: true,
    geolocationPermission: 'prompt',
    hasServiceWorker: true,
  });

  const pwaCaps = Object.fromEntries(regDefault.pwa.capabilities.map((c) => [c.id, c.status]));
  assert.equal(pwaCaps.pwa_dashboard, 'supported');
  assert.equal(pwaCaps.pwa_family_ui, 'supported');
  assert.equal(pwaCaps.pwa_device_ui, 'supported');
  assert.equal(pwaCaps.pwa_web_push, 'permission_required');
  assert.equal(pwaCaps.pwa_location, 'permission_required');
  assert.equal(pwaCaps.pwa_bg_app_monitoring, 'unsupported');

  const androidCaps = Object.fromEntries(regDefault.android.capabilities.map((c) => [c.id, c.status]));
  assert.equal(androidCaps.android_app_usage, 'permission_required');
  assert.equal(androidCaps.android_app_restrictions, 'conditional');

  const iosCaps = Object.fromEntries(regDefault.ios.capabilities.map((c) => [c.id, c.status]));
  assert.equal(iosCaps.ios_screen_time, 'entitlement_required');

  const windowsCaps = Object.fromEntries(regDefault.windows.capabilities.map((c) => [c.id, c.status]));
  assert.equal(windowsCaps.windows_usage, 'conditional');

  const regGranted = buildGuardianCapabilityRegistry({
    hasNotificationApi: true,
    notificationPermission: 'granted',
    hasGeolocationApi: true,
    geolocationPermission: 'granted',
    hasServiceWorker: true,
  });
  const pwaGranted = Object.fromEntries(regGranted.pwa.capabilities.map((c) => [c.id, c.status]));
  assert.equal(pwaGranted.pwa_web_push, 'supported');
  assert.equal(pwaGranted.pwa_location, 'supported');
});


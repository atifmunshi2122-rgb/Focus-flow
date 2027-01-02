import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResponsiveCameraConstraints,
  computeContainedVideoRect,
  computeMobilePreviewDimensions,
  evaluateFullBodyFraming,
  projectLandmarkToCanvas,
  type PoseLandmark2D,
} from '../src/lib/fitness/cameraViewportLayout.ts';

function makeFullBodyLandmarks(): PoseLandmark2D[] {
  const arr: PoseLandmark2D[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  arr[0] = { x: 0.5, y: 0.14, visibility: 0.98 };
  arr[11] = { x: 0.41, y: 0.27, visibility: 0.97 };
  arr[12] = { x: 0.59, y: 0.27, visibility: 0.97 };
  arr[23] = { x: 0.44, y: 0.52, visibility: 0.97 };
  arr[24] = { x: 0.56, y: 0.52, visibility: 0.97 };
  arr[25] = { x: 0.43, y: 0.71, visibility: 0.96 };
  arr[26] = { x: 0.57, y: 0.71, visibility: 0.96 };
  arr[27] = { x: 0.43, y: 0.88, visibility: 0.95 };
  arr[28] = { x: 0.57, y: 0.88, visibility: 0.95 };
  arr[31] = { x: 0.42, y: 0.91, visibility: 0.92 };
  arr[32] = { x: 0.58, y: 0.91, visibility: 0.92 };
  return arr;
}

describe('Health System Mobile Camera Full-Body Preview Fix', () => {
  it('requests portrait-friendly constraints on mobile viewports and landscape on desktop', () => {
    const mobile = buildResponsiveCameraConstraints({
      viewportWidth: 390,
      viewportHeight: 844,
      facingMode: 'user',
    });
    assert.equal(mobile.isMobilePortrait, true);
    const mobileVideo = mobile.constraints.video as MediaTrackConstraints;
    assert.deepEqual(mobileVideo.facingMode, { ideal: 'user' });
    assert.equal((mobileVideo.height as ConstrainULongRange).ideal, 1280);
    assert.equal((mobileVideo.width as ConstrainULongRange).ideal, 720);

    const desktop = buildResponsiveCameraConstraints({
      viewportWidth: 1440,
      viewportHeight: 900,
      facingMode: 'environment',
    });
    assert.equal(desktop.isMobilePortrait, false);
    const desktopVideo = desktop.constraints.video as MediaTrackConstraints;
    assert.equal((desktopVideo.width as ConstrainULongRange).ideal, 1280);
    assert.equal((desktopVideo.height as ConstrainULongRange).ideal, 720);
  });

  it('allocates >= 60% of viewport height across all standard mobile viewports (360x800, 375x812, 390x844, 412x915)', () => {
    const viewports = [
      { w: 360, h: 800 },
      { w: 375, h: 812 },
      { w: 390, h: 844 },
      { w: 412, h: 915 },
    ];
    for (const vp of viewports) {
      const dims = computeMobilePreviewDimensions(vp.w, vp.h);
      assert.equal(dims.isMobilePortrait, true);
      assert.equal(
        dims.viewportUtilizationRatio >= 0.65,
        true,
        `Expected >= 65% height on ${vp.w}x${vp.h}, got ${dims.viewportUtilizationRatio}`
      );
      assert.equal(
        dims.previewHeightPx >= 500,
        true,
        `Expected >= 500px preview height on ${vp.w}x${vp.h}, got ${dims.previewHeightPx}`
      );
    }
  });

  it('computes distortion-free object-contain video rect for both portrait and landscape streams', () => {
    const rectPortrait = computeContainedVideoRect({
      containerWidth: 374,
      containerHeight: 574,
      videoWidth: 720,
      videoHeight: 1280,
    });
    assert.ok(rectPortrait.drawWidth <= 374 + 0.01);
    assert.ok(rectPortrait.drawHeight <= 574 + 0.01);
    const renderedAspect = rectPortrait.drawWidth / rectPortrait.drawHeight;
    assert.ok(Math.abs(renderedAspect - 720 / 1280) < 0.005);

    const rectLandscape = computeContainedVideoRect({
      containerWidth: 374,
      containerHeight: 574,
      videoWidth: 1280,
      videoHeight: 720,
    });
    assert.ok(Math.abs(rectLandscape.drawWidth - 374) < 0.5);
    assert.ok(rectLandscape.offsetY > 0);
    assert.ok(Math.abs(rectLandscape.drawWidth / rectLandscape.drawHeight - 16 / 9) < 0.005);
  });

  it('projects normalized landmarks accurately into contained video rect for both mirrored front & rear cameras', () => {
    const rect = computeContainedVideoRect({
      containerWidth: 400,
      containerHeight: 600,
      videoWidth: 720,
      videoHeight: 1280,
    });
    const ptNormal = projectLandmarkToCanvas({ x: 0.25, y: 0.5 }, rect, false);
    const ptMirrored = projectLandmarkToCanvas({ x: 0.25, y: 0.5 }, rect, true);
    assert.ok(Math.abs(ptNormal.y - ptMirrored.y) < 0.001);
    assert.ok(Math.abs(ptNormal.x + ptMirrored.x - (2 * rect.offsetX + rect.drawWidth)) < 0.01);
  });

  it('evaluates full-body framing accurately: head-to-feet vs cropped feet vs too close', () => {
    const full = evaluateFullBodyFraming(makeFullBodyLandmarks());
    assert.equal(full.isFullBodyFramed, true);
    assert.equal(full.headVisible, true);
    assert.equal(full.anklesOrFeetVisible, true);

    const noFeet = makeFullBodyLandmarks();
    noFeet[27] = { x: 0.43, y: 1.05, visibility: 0.1 };
    noFeet[28] = { x: 0.57, y: 1.05, visibility: 0.1 };
    noFeet[29] = { x: 0.43, y: 1.06, visibility: 0.1 };
    noFeet[30] = { x: 0.57, y: 1.06, visibility: 0.1 };
    noFeet[31] = { x: 0.42, y: 1.08, visibility: 0.1 };
    noFeet[32] = { x: 0.58, y: 1.08, visibility: 0.1 };
    const missingFeet = evaluateFullBodyFraming(noFeet);
    assert.equal(missingFeet.isFullBodyFramed, false);
    assert.equal(missingFeet.anklesOrFeetVisible, false);
    assert.match(missingFeet.guidance, /Step back/i);

    const empty = evaluateFullBodyFraming(null);
    assert.equal(empty.isFullBodyFramed, false);
  });
});

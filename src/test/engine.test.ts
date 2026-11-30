// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isUsableEngineResponse } from '../engine/WasmPlayEngine';
import { createEngine } from '../engine';

describe('isUsableEngineResponse (wasm probe guard)', () => {
  it('rejects the SPA-fallback signature (HTTP 200 + text/html)', () => {
    expect(isUsableEngineResponse(200, 'text/html; charset=utf-8')).toBe(false);
  });

  it('rejects non-2xx responses even with JS-ish content type', () => {
    expect(isUsableEngineResponse(404, 'application/javascript')).toBe(false);
    expect(isUsableEngineResponse(500, 'application/octet-stream')).toBe(false);
  });

  it('accepts real engine artifacts', () => {
    expect(isUsableEngineResponse(200, 'application/javascript')).toBe(true);
    expect(isUsableEngineResponse(200, 'application/octet-stream')).toBe(true);
    expect(isUsableEngineResponse(200, 'application/wasm')).toBe(true);
    expect(isUsableEngineResponse(200, null)).toBe(true);
  });
});

describe('createEngine', () => {
  it("'demo' preference returns the demo engine without probing", async () => {
    const engine = await createEngine('demo');
    expect(engine.kind).toBe('demo');
    expect(engine.displayName.toLowerCase()).toContain('demo');
  });
});

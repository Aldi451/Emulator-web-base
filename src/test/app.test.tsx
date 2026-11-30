// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import App from '../App';

afterEach(() => {
  cleanup();
});

describe('App smoke test', () => {
  it('mounts the shell, sidebar navigation and library empty state', async () => {
    render(<App />);
    // Brand + navigation render.
    expect(screen.getByText('EMULATOR')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Library/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Player/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Inspector/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Settings/i })).toBeTruthy();
    // Player stays mounted (for the console session).
    expect(document.getElementById('outputCanvas')).toBeTruthy();
    // Library view shows its dropzone.
    expect(screen.getByText(/Drop games here/i)).toBeTruthy();
  });

  it('navigates between views without crashing', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Inspector/i }));
    expect(await screen.findByRole('heading', { name: /^Inspector$/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Settings/i }));
    expect(await screen.findByRole('heading', { name: /^Settings$/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Player/i }));
    expect(screen.getByText(/No game booted/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Library/i }));
  });
});

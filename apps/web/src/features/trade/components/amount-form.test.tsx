// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLiquidGlass } from '@/components/test-glass';
import { AMOUNT_ERRORS } from '../amount';
import { AmountForm } from './amount-form';

beforeEach(() => {
  stubLiquidGlass();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderForm({ defaultAmount = '20', readOnly = false } = {}) {
  const onSubmit = vi.fn();
  render(
    <AmountForm defaultAmount={defaultAmount} onSubmit={onSubmit} readOnly={readOnly}>
      <button type="submit">Review order</button>
    </AmountForm>,
  );
  const field = screen.getByLabelText('Amount') as HTMLInputElement;
  const chips = within(screen.getByRole('group', { name: 'Quick amounts' }));
  return { onSubmit, field, chip: (name: string) => chips.getByRole('button', { name }) };
}

describe('AmountForm quick amounts', () => {
  it('offers $10, $20, $50 and $100 and presses the one matching the field', () => {
    const { chip } = renderForm();
    const group = screen.getByRole('group', { name: 'Quick amounts' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['$10', '$20', '$50', '$100']);
    expect(chip('$20').getAttribute('aria-pressed')).toBe('true');
    expect(chip('$50').getAttribute('aria-pressed')).toBe('false');
    // Chips never submit the form on their own.
    for (const button of within(group).getAllByRole('button')) {
      expect(button.getAttribute('type')).toBe('button');
    }
  });

  it('writes the amount as a decimal string and submits it', async () => {
    const user = userEvent.setup();
    const { onSubmit, field, chip } = renderForm();

    await user.click(chip('$50'));
    expect(field.value).toBe('50');
    expect(chip('$50').getAttribute('aria-pressed')).toBe('true');
    expect(chip('$20').getAttribute('aria-pressed')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Review order' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('50'));
  });

  it('works from the keyboard', async () => {
    const user = userEvent.setup();
    const { field, chip } = renderForm();

    field.focus();
    await user.tab();
    expect(document.activeElement).toBe(chip('$10'));
    await user.keyboard('{Enter}');
    expect(field.value).toBe('10');
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(chip('$50'));
    await user.keyboard(' ');
    expect(field.value).toBe('50');
  });

  it('clears a validation error when a chip sets a valid amount', async () => {
    const user = userEvent.setup();
    const { onSubmit, field, chip } = renderForm();

    await user.clear(field);
    await user.type(field, '1.1234567');
    await user.click(screen.getByRole('button', { name: 'Review order' }));
    expect(await screen.findByText(AMOUNT_ERRORS.decimals)).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(chip('$100'));
    await waitFor(() => expect(screen.queryByText(AMOUNT_ERRORS.decimals)).toBeNull());
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(field.value).toBe('100');
  });

  it('still warns under the gasless minimum after a chip', async () => {
    const user = userEvent.setup();
    const { field, chip } = renderForm({ defaultAmount: '5' });
    expect(screen.getByText('Gas-free trades need about $10 or more.')).toBeTruthy();
    await user.click(chip('$10'));
    expect(field.value).toBe('10');
    expect(screen.queryByText('Gas-free trades need about $10 or more.')).toBeNull();
  });

  it('disables the chips in the read-only preview', async () => {
    const user = userEvent.setup();
    const { field, chip } = renderForm({ readOnly: true });
    expect((chip('$50') as HTMLButtonElement).disabled).toBe(true);
    await user.click(chip('$50'));
    expect(field.value).toBe('20');
  });

  it('sits in liquid glass that falls back to frosted glass without SVG backdrop filters', () => {
    renderForm();
    const glass = screen.getByRole('group', { name: 'Quick amounts' }).parentElement!;
    expect(glass.dataset.slot).toBe('glass-control');
    // jsdom has no CSS.supports, like a browser without url() backdrop filters.
    expect(glass.dataset.refract).toBe('false');
    expect(glass.style.backdropFilter).toContain('blur');
  });
});

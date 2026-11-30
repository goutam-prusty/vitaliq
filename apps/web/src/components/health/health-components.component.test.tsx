// @vitest-environment happy-dom
import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MetricCard, EstimateBadge, MissingDataNote, EmptyState } from './index';

describe('Shared Health Components', () => {
  it('renders null metric value as "—" with accessible label and never as 0', async () => {
    const { container } = render(<MetricCard title="Resting Heart Rate" value={null} unit="bpm" />);

    const dash = screen.getByText('—');
    expect(dash).toBeDefined();
    expect(screen.queryByText('0')).toBeNull();
    expect(dash.getAttribute('aria-label')).toBe('Resting Heart Rate: No data recorded');

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('renders defined numeric value with tabular numerals and unit', async () => {
    const { container } = render(
      <MetricCard title="Weight" value={74.5} unit="kg" measuredAt="2026-11-29T10:00:00Z" />,
    );

    expect(screen.getByText('74.5')).toBeDefined();
    expect(screen.getByText('kg')).toBeDefined();
    expect(screen.getByText('Weight')).toBeDefined();

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('renders EstimateBadge when isEstimate is true', async () => {
    render(<MetricCard title="Body Fat" value={18.2} unit="%" isEstimate={true} />);

    expect(screen.getByText('Estimate')).toBeDefined();
  });

  it('renders availability state when permission is revoked', async () => {
    render(
      <MetricCard title="Steps" value={null} unit="steps" availability="permission_revoked" />,
    );

    expect(screen.getByText('Permission revoked')).toBeDefined();
  });

  it('renders MissingDataNote with calm message', async () => {
    const { container } = render(<MissingDataNote message="No glucose readings recorded today." />);

    expect(screen.getByText('No glucose readings recorded today.')).toBeDefined();

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('renders EmptyState with action button', async () => {
    const onAction = vi.fn();
    const { container } = render(
      <EmptyState
        title="No Blood Pressure Logs"
        description="Record your first reading to see trends."
        actionLabel="Log Blood Pressure"
        onAction={onAction}
      />,
    );

    expect(screen.getByText('No Blood Pressure Logs')).toBeDefined();
    const btn = screen.getByRole('button', { name: 'Log Blood Pressure' });
    expect(btn).toBeDefined();
    btn.click();
    expect(onAction).toHaveBeenCalledTimes(1);

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});

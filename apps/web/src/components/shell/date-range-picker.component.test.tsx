// @vitest-environment happy-dom
import * as React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { DateRangePicker } from './date-range-picker';

const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams('range=30D');

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => '/overview',
  useSearchParams: () => mockSearchParams,
}));

describe('DateRangePicker Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams('range=30D');
  });

  it('renders all presets and marks 30D active by default', async () => {
    const { container } = render(<DateRangePicker />);

    expect(screen.getByRole('button', { name: '7D' })).toBeDefined();
    expect(screen.getByRole('button', { name: '30D' })).toBeDefined();
    expect(screen.getByRole('button', { name: '90D' })).toBeDefined();
    expect(screen.getByRole('button', { name: '1Y' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'custom' })).toBeDefined();

    const activeBtn = screen.getByRole('button', { name: '30D' });
    expect(activeBtn.getAttribute('aria-pressed')).toBe('true');

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('navigates to new range parameter when preset clicked', () => {
    render(<DateRangePicker />);

    const btn7d = screen.getByRole('button', { name: '7D' });
    fireEvent.click(btn7d);

    expect(mockPush).toHaveBeenCalledWith('/overview?range=7D');
  });

  it('toggles compare parameter when compare button clicked', () => {
    render(<DateRangePicker />);

    const compareBtn = screen.getByRole('button', { name: 'Compare to previous period' });
    fireEvent.click(compareBtn);

    expect(mockPush).toHaveBeenCalledWith('/overview?range=30D&compare=true');
  });

  it('renders custom date form when custom preset is active', () => {
    mockSearchParams = new URLSearchParams('range=custom&from=2026-01-01&to=2026-01-31');
    render(<DateRangePicker />);

    expect(screen.getByLabelText('Start Date')).toBeDefined();
    expect(screen.getByLabelText('End Date')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDefined();
  });
});

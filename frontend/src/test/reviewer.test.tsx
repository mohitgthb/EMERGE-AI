import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import LandingPage from '@/pages/LandingPage';

it('shows local reviewers all five sample logins and the separate admin URL', () => {
  render(<LandingPage />);
  const panel = screen.getByRole('complementary', {name:'Reviewer logins'});
  for (const value of ['MH-12-AMB-001','MH-12-FB-001','MH-12-POL-001','Ruby Hall Clinic','ADMIN-001','emerge123']) {
    expect(panel).toHaveTextContent(value);
  }
  expect(screen.getByText(window.location.origin+'/admin/login')).toHaveAttribute('href','/admin/login');
  expect(screen.getByRole('link',{name:'Hospital'})).toHaveAttribute('href','/login?role=HOSPITAL');
});

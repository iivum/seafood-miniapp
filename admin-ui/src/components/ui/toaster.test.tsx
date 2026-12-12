import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { Toaster, useToast } from './toaster';

function Orders() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.success('已同意退款')}>操作</button>
      <Link to="/admin/orders/second">查看另一笔订单</Link>
      <Toaster />
    </>
  );
}

it('进入另一笔订单后不再显示上一笔的操作结果', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/admin/orders/first']}><Orders /></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: '操作' }));
  expect(screen.getByText('已同意退款')).toBeVisible();
  await user.click(screen.getByRole('link'));
  expect(screen.queryByText('已同意退款')).not.toBeInTheDocument();
});

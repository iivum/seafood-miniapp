import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Shipment } from '@/types/api';

interface Props {
  ids: string[];
  mode: 'ship' | 'tracking' | 'batch';
  busy: boolean;
  onClose: () => void;
  onConfirm: (tracking?: Shipment) => void;
}

export function ShipmentDialog({ ids, mode, busy, onClose, onConfirm }: Props) {
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [error, setError] = useState('');
  const batch = mode === 'batch';
  const adding = mode === 'tracking';
  const action = adding ? '保存物流' : '确认发货';

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{batch ? `批量发货（${ids.length} 单）` : adding ? '补录物流' : '发货确认'}</DialogTitle>
          <DialogDescription>
            {batch ? '确认以下订单均已发出。物流单号需在各订单详情中分别补录。'
              : adding ? '请核对承运商和单号，保存后顾客即可查看。'
              : '请确认包裹已经发出。暂时没有单号时可将两项留空，稍后在此补录。'}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-40 overflow-y-auto break-all rounded-md bg-bg p-3 font-mono text-sm">
          {ids.map((id) => <li key={id}>{id}</li>)}
        </ul>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (busy || !ids.length) return;
          const company = carrier.trim();
          const number = trackingNumber.trim();
          if (!batch && (adding || company || number) && !(company && number)) {
            setError('请同时填写承运商和物流单号');
            return;
          }
          onConfirm(company && number ? { carrier: company, trackingNumber: number } : undefined);
        }}>
          {!batch && <>
            <div className="space-y-1">
              <Label htmlFor="carrier">承运商</Label>
              <Input id="carrier" maxLength={50} value={carrier} disabled={busy}
                onChange={(e) => { setCarrier(e.target.value); setError(''); }} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="trackingNumber">物流单号</Label>
              <Input id="trackingNumber" maxLength={50} value={trackingNumber} disabled={busy}
                onChange={(e) => { setTrackingNumber(e.target.value); setError(''); }} />
            </div>
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
          </>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>返回核对</Button>
            <Button type="submit" disabled={busy || !ids.length}>{busy ? '处理中…' : action}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

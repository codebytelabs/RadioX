import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { createCustomStation } from '@/lib/customStation';
import { useI18n } from '@/hooks/useI18n';
import type { RadioStation } from '@/types/station';

interface AddStationDialogProps {
  onAdd: (station: RadioStation) => void;
  trigger?: React.ReactNode;
}

export function AddStationDialog({ onAdd, trigger }: AddStationDialogProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [errorKey, setErrorKey] = useState<'' | 'required' | 'invalidUrl'>('');

  const handleSubmit = () => {
    if (!name.trim() || !url.trim()) {
      setErrorKey('required');
      return;
    }
    try {
      new URL(url.trim());
    } catch {
      setErrorKey('invalidUrl');
      return;
    }

    const station = createCustomStation(name, url);
    onAdd(station);
    setName('');
    setUrl('');
    setErrorKey('');
    setOpen(false);
  };

  const error = errorKey === 'required'
    ? t('addStationErrRequired', 'Name and stream URL are required')
    : errorKey === 'invalidUrl'
      ? t('addStationErrInvalidUrl', 'Enter a valid URL (https://...)')
      : '';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button variant="outline" size="sm" className="h-7 text-[10px] border-white/10 bg-white/5">
            <Plus className="w-3 h-3 mr-1" />
            {t('settingsAddStreamUrl', 'Add stream URL')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="border-[var(--rx-border)] text-[var(--rx-text)] sm:max-w-sm" style={{ background: 'var(--rx-bg-soft)' }}>
        <DialogHeader>
          <DialogTitle className="text-sm">
            {t('addStationTitle', 'Add Custom Station')}
          </DialogTitle>
          <DialogDescription className="text-xs text-gray-400">
            {t('addStationDesc', 'Enter a direct stream or playlist URL (.m3u / .pls)')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 pt-1">
          <Input
            placeholder={t('addStationNamePlaceholder', 'Station name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rx-input border-0 shadow-none focus-visible:ring-0"
          />
          <Input
            placeholder={t('addStationUrlPlaceholder', 'Stream URL (https://...)')}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="rx-input border-0 shadow-none focus-visible:ring-0"
          />
          {error && <p className="text-[10px] text-red-400">{error}</p>}
          <Button onClick={handleSubmit} className="w-full text-xs font-semibold" style={{ background: 'var(--rx-accent)', color: 'var(--rx-bg)' }}>
            {t('addStationSavePlay', 'Save & Play')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

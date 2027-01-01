import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { REGIONS, RIOT_REGIONS } from '@/lib/regions';

export function RegionSelect({
  value,
  onValueChange,
  label = 'Server',
}: {
  value: string;
  onValueChange: (value: string) => void;
  label?: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue placeholder="Server" />
      </SelectTrigger>
      <SelectContent>
        {RIOT_REGIONS.map((region) => (
          <SelectItem key={region} value={region}>
            {REGIONS[region].label} · {REGIONS[region].name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

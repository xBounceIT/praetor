import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

// Keep the complete value available to keyboard and touch users even when the column is narrow.
export default function TextValue({ value }: { value: string | null }) {
  if (!value) return '—';
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="block h-auto max-w-full truncate p-0 text-left text-[length:inherit] font-[inherit]"
          title={value}
        >
          {value}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-w-[calc(100vw-2rem)] text-sm wrap-anywhere" align="start">
        {value}
      </PopoverContent>
    </Popover>
  );
}

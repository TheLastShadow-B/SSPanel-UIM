import { Meter as MeterPrimitive } from '@base-ui/react/meter';

/** How much of something is left. The words beside it carry the numbers; the bar only shows the share. */
export function Meter({
  label,
  text,
  value,
  max,
}: {
  readonly label: string;
  /** The value in words, such as "312 GB of 500 GB". */
  readonly text: string;
  readonly value: number;
  readonly max: number;
}) {
  return (
    <MeterPrimitive.Root aria-label={label} value={value} max={max} getAriaValueText={() => text}>
      <MeterPrimitive.Track className="h-2 overflow-hidden rounded-sm bg-muted-strong">
        <MeterPrimitive.Indicator className="h-full rounded-sm bg-primary" />
      </MeterPrimitive.Track>
    </MeterPrimitive.Root>
  );
}

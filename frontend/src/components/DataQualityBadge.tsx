/**
 * Data-quality badge: tells the viewer how much to trust a satellite scene.
 * Uses the cloud % and valid-data % measured inside the analysis area.
 */
interface DataQualityBadgeProps {
  label: string;
  product: { cloudCover?: number; validCoverage?: number; acquisitionDate?: string } | null;
}

export function getQuality(product: DataQualityBadgeProps['product']) {
  if (!product) return null;
  const cloud = product.cloudCover ?? 0;
  const valid = product.validCoverage ?? 100;
  if (valid < 90) return { text: 'Partial coverage', color: 'bg-red-500/15 text-red-300 border-red-500/40', hint: `Only ${valid.toFixed(0)}% of the area has data` };
  if (cloud > 25) return { text: 'Cloudy', color: 'bg-orange-500/15 text-orange-300 border-orange-500/40', hint: `${cloud.toFixed(0)}% cloud in the area - numbers are less reliable` };
  if (cloud > 10) return { text: 'Some cloud', color: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40', hint: `${cloud.toFixed(0)}% cloud in the area` };
  return { text: 'Clear', color: 'bg-green-500/15 text-green-300 border-green-500/40', hint: `${cloud.toFixed(0)}% cloud, ${valid.toFixed(0)}% coverage` };
}

export default function DataQualityBadge({ label, product }: DataQualityBadgeProps) {
  const q = getQuality(product);
  if (!q || !product) return null;
  const date = product.acquisitionDate ? new Date(product.acquisitionDate).toLocaleDateString() : '';
  return (
    <span
      title={q.hint}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] ${q.color}`}
    >
      <span className="text-gray-400">{label} {date}</span>
      <strong>{q.text}</strong>
    </span>
  );
}

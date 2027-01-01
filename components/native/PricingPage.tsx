import { Reading } from './Reading';
import type { NativeRouteProps } from './registry';
import { supportWords as w } from '@/lib/ui-strings';
export default function PricingPage(page:NativeRouteProps){
 return <Reading page={page} emphasis="comparison"><div className="rr-free"><strong>{w.free} {w.price}</strong><p>{w.closed}</p></div></Reading>;
}

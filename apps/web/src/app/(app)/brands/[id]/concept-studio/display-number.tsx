/** Consistent, consumer-friendly numeric typography. */
export function DisplayNumber({ value, size="large", compact=false }: {value:number|string;size?:"large"|"medium"|"small"|"mini";compact?:boolean}) {
  const raw=typeof value==="number"?(compact?Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(value):Intl.NumberFormat("en",{maximumFractionDigits:2}).format(value)):value;
  return <span className={"studio-number studio-number-"+size} title={String(value)}>{raw}</span>;
}

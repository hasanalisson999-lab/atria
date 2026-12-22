"use client";
import { useState } from "react";
import { Plus, Check, EyeOff, Undo2 } from "@/components/icons";
export function PreviewActions({status}:{status:string}) {
  const [tracked,setTracked]=useState(status==="tracked");
  const [hidden,setHidden]=useState(status==="ignored");
  return <div className="flex items-center gap-2"><button type="button" className="bp-primary" aria-pressed={tracked} onClick={()=>setTracked(!tracked)}>{tracked?<Check className="size-4"/>:<Plus className="size-4"/>}{tracked?"Tracking":"Track brand"}</button><button type="button" className="bp-secondary" aria-pressed={hidden} aria-label={hidden?"Restore brand":"Hide brand"} onClick={()=>setHidden(!hidden)}>{hidden?<Undo2 className="size-4"/>:<EyeOff className="size-4"/>}</button></div>;
}

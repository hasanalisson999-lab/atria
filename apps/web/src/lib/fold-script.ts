/**
 * Inline <head> script, run before the page paints so nothing flickers:
 * - restores collapsed panels (see lib/fold.ts)
 * - removes retired theme preferences so every visit uses Atria
 * Kept out of the client modules so the server gets the plain string.
 */
export const FOLD_SCRIPT = `try{var d=document.documentElement;d.removeAttribute("data-ui");localStorage.removeItem("ui-theme");for(const n of ["sidebar","labnav"]){if(localStorage.getItem("fold:"+n)==="collapsed")d.setAttribute("data-"+n,"collapsed")}var ap=localStorage.getItem("atria:appearance");if(ap){var p=JSON.parse(ap);if(p&&typeof p.accent==="string"&&/^#[0-9a-fA-F]{6}$/.test(p.accent))d.style.setProperty("--brand-accent",p.accent);if(p&&p.transparentSidebar)d.setAttribute("data-sidebar-transparent","true");if(p&&p.density==="compact")d.setAttribute("data-density","compact")}}catch(e){}`;

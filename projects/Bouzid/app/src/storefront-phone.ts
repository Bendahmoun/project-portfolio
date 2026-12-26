// Phones typed with Arabic digits or dots are converted to the format the server accepts.
export function normalizePhone(value:string){return value.replace(/[\u0660-\u0669]/g,d=>String(d.charCodeAt(0)-0x0660)).replace(/[\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-0x06F0)).replace(/[.\u00A0]/g,' ').replace(/\s+/g,' ').trim();}

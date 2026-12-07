// Contract for a future local extractor. No network, upload, OCR or automatic posting here.
export type DocumentInput={mime:"application/pdf"|"image/jpeg"|"image/png";bytes:Uint8Array};
export type DocumentDraft={description:string;amountCents:number|null;dueDate:string|null;source:"local-text"|"local-ocr"|"manual";warnings:string[]};
export interface LocalDocumentExtractor {extract(input:DocumentInput):Promise<DocumentDraft>}
export function validateDocumentInput(input:DocumentInput){
  if(!["application/pdf","image/jpeg","image/png"].includes(input.mime)||!(input.bytes instanceof Uint8Array)||input.bytes.length===0||input.bytes.length>10_000_000)throw new Error("Documento inválido ou acima de 10 MB.");
}
export function reviewDocument(draft:DocumentDraft,approved:boolean){
  if(!approved||!draft.description.trim()||draft.description.trim().length>120||draft.amountCents===null||!Number.isSafeInteger(draft.amountCents)||draft.amountCents<=0||draft.amountCents>100_000_000||!draft.dueDate)throw new Error("Revise e confirme os dados do documento.");
  const d=Date.parse(draft.dueDate+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate)||!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==draft.dueDate)throw new Error("Vencimento inválido.");
  return {description:draft.description.trim(),amountCents:draft.amountCents,dueDate:draft.dueDate};
}

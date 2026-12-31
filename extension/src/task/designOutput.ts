/** One dynamic output panel: never show idle chrome or conceal actionable reviews. */
export function needsDesignOutput(busy:boolean,notice:string,pending:unknown,artifact:unknown,navigation:unknown,history:boolean):boolean{
 return busy||!!notice||!!pending||!!artifact||!!navigation||history;
}

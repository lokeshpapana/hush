import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {createRequire} from "node:module";
const dir=await mkdtemp(join(process.cwd(),".action-first-"));
try {
 const out=join(dir,"test.cjs");
 await build({stdin:{contents:'export * from "./src/task/actionFirst";export {planTask} from "./src/task/planner";',resolveDir:process.cwd(),loader:"ts"},bundle:true,format:"cjs",platform:"node",outfile:out});
 const {normalizeActionRequest,isNewOrProtectedCommand,mayAsk,planTask,shortReply}=createRequire(import.meta.url)(out);
 for(const [raw,label,value] of [["Fill Feedback with Great session","Feedback","Great session"],["Change Feedback to Good work","Feedback","Good work"],['Put "New topic" in Subject',"Subject","New topic"],["Please update Subject to Meeting","Subject","Meeting"]]){
  assert.deepEqual(planTask(normalizeActionRequest(raw)),{kind:"fill",assignments:[{label,value}]});
 }
 assert.equal(planTask(normalizeActionRequest("Search for Godot")).kind,"navigation");
 assert.equal(planTask(normalizeActionRequest("Submit this form")).kind,"unknown");
 for(const command of ["Submit this","Delete my account","Fill Feedback with new text","open example.com","my password is test","cancel"])assert(isNewOrProtectedCommand(command),command);
 assert(!isNewOrProtectedCommand("Great session"));assert(!isNewOrProtectedCommand("Subject"));
 assert(mayAsk(0));assert(mayAsk(1));assert(!mayAsk(2));assert(!mayAsk(3));
 assert.equal(shortReply("Hello Hush"),"Ready.");assert.equal(shortReply("Thanks"),"You're welcome.");
 console.log("PASS action aliases, exact literal values, protected/fresh instruction isolation, two-question cap, no unnecessary greetings.");
} finally {await rm(dir,{recursive:true,force:true});}

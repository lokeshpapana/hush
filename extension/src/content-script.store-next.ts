// Store 1.1: task and reviewed guide handlers only, no legacy extraction.
import {registerTaskHandlers} from "./task/dom";
import {registerGuideHandlers} from "./guide/dom";
registerTaskHandlers(true);
registerGuideHandlers();

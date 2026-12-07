const fetchIDN = require("./fetchLIVEIDN");
const fetchShowroom = require("./fetchLIVESR");
const gen = require("./generate-readme");

(async () => {
  let changed = false;
  changed = (await fetchIDN()) || changed;
  changed = (await fetchShowroom()) || changed;
  gen();
})();

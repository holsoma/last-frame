import assert from "node:assert/strict";
import test from "node:test";
import { repositorySlug } from "../src/lib/repository.ts";

test("the GitHub header uses the template owner's repository for Actions and local clones",()=>{
  for(const value of ["viewer/watch-list","https://github.com/viewer/watch-list.git","git@github.com:viewer/watch-list.git","ssh://git@github.com/viewer/watch-list/"]){
    assert.equal(repositorySlug(value),"viewer/watch-list");
  }
});
test("only a GitHub slug is exposed to the browser",()=>{
  for(const value of ["","https://example.com/user/watch","https://secret@github.com/viewer/watch.git","owner/..","https://github.com/viewer/watch?token=x"]){
    assert.equal(repositorySlug(value),"holsoma/last-frame");
  }
});

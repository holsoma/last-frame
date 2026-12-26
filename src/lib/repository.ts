// Pass only the public owner and repository name into the static export.
export function repositorySlug(input:string){
  const match=/^(?:(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/))?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(input);
  if(!match || /^\.+$/.test(match[2]))return "holsoma/last-frame";
  return match[1]+"/"+match[2];
}

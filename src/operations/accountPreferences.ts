const choices = {
  homePage: ['dashboard','calendar','library','analytics'],
  autoWorkspace: ['last','none'], defaultView: ['list','cards','kanban'],
  calendarView: ['week','month'], contentSort: ['recent','oldest','status','performance'],
  aiLanguage: ['pt-BR','en-US','es'],
};
const flags = ['persistentFilters','openLastPage','restoreContext'];
export function validPreferences(input:unknown): input is Record<string,string|boolean> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const value = input as Record<string,unknown>;
  return Object.keys(input).length === Object.keys(choices).length + flags.length &&
    flags.every(key => typeof value[key] === 'boolean') &&
    Object.entries(choices).every(([key,options]) => typeof value[key] === 'string' && options.includes(value[key] as string));
}

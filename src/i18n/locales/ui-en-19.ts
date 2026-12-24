export const ui19 = {
  indexApproval: {
    titleBuild: 'Build the semantic search index?',
    titleRebuild: 'Index the whole vault again?',
    titleResume: 'Continue the stopped index run?',
    why: {
      missing:
        'This vault has no semantic search index for the model "{p2}". To use semantic search, every file in the vault has to be read once.',
      changed:
        '{p0} of the {p1} files to index are new or changed, so almost the whole vault has to be indexed again. This also happens when syncing, copying or restoring only changes the modified times.',
      stopped:
        'An index run was stopped before it finished. Files already indexed are skipped, and only the rest are indexed. Semantic search is available once it is complete.',
      rebuild:
        'This deletes the current semantic search index and builds it again from the start. A file you edit is indexed again on its own, so this is only needed when search results look wrong or many notes were indexed without their names.',
      keyword:
        'This builds the keyword index again from the start. A file you edit is indexed again on its own, so this is only needed when search results look wrong.',
    },
    scope: 'Files',
    scopeText: '{p0} files, about {p1} MB.',
    scopeLeft: 'Those of the {p0} files that are not indexed yet.',
    textFilesLeftOut:
      'CSV, TSV and TXT files are used for keyword search only, because sending them to this model is not allowed.',
    place: 'Where the content goes',
    placeLocal: 'Processed on this computer only. Nothing is sent out.',
    placeRemote:
      'The names and content of all these files are sent to {p0}. Charges may apply.',
    time: 'How long it takes',
    timeLocal:
      'A test with 400 notes took about 2 minutes. More files or a slower computer take longer.',
    timeRemote: 'Depends on the number of files and the speed of the service.',
    timeKeyword: 'Short. It takes longer with thousands of files.',
    meanwhile: 'Meanwhile',
    meanwhileText:
      'You can keep using Obsidian. Until it finishes, keyword search is used instead of semantic search.',
    meanwhileKeyword: 'You can keep using Obsidian.',
    stopping: 'Stopping',
    stoppingText:
      'Press "Stop", shown with the progress. If you close Obsidian, the remaining files are indexed the next time it starts.',
    start: 'Index the whole vault',
    resume: 'Continue indexing',
    keywordOnly: 'Use keyword search only',
    later: 'Later',
    review: 'Review',
    dontAsk: 'Don’t ask again',
    stop: 'Stop',
    stopped:
      'Verbex: Indexing stopped. What was indexed is kept. To continue, use the "Update index" command.',
    stoppedEarly:
      'Verbex: Stopped before it began. The current semantic search index is unchanged.',
    busy: 'Verbex: The vault is already being indexed.',
    notice:
      'Verbex: Indexing {p0} files needs your approval. Until then, keyword search is used.',
    waiting:
      'Semantic index: waiting for approval to index the whole vault. Until then, keyword search is used.',
    textNotice:
      'Verbex: This vault has {p0} CSV, TSV and TXT files (about {p1} MB). They are used in search and answers only if you allow it.',
    textTitle: 'Add CSV, TSV and TXT files to search?',
    textIntro:
      'This vault has {p0} of these files (about {p1} MB). If you add them, search and answers use their content too.',
    existing: 'Current index',
    existingText: 'Your note index stays as it is. Only these files are added.',
    leftOut: 'Left out',
    leftOutText: 'Files over 1 MB are not added: {p0}.',
    textPlaceLocal:
      'The index is built on this computer only. Passages found for a question are sent to the chat model, just like notes.',
    textPlaceRemote:
      'The keyword index is built on this computer only. Passages found for a question are sent to the chat model, just like notes. To use the files in semantic search too, turn on the option below.',
    textSend: 'Use in semantic search too: sends the file content to {p0}.',
    undo: 'Undo',
    undoText:
      'You can remove them at any time in the Search tab of the settings.',
    textStart: 'Add to search',
    textNever: 'Don’t add',
    settingName: 'CSV, TSV and TXT search',
    settingDesc:
      'Use tables and text files in the vault for search and answers. Files over 1 MB are left out.',
    sendName: 'CSV, TSV and TXT semantic search',
    sendDesc:
      'To use these files in semantic search, their content has to be sent to {p0}. When off, they are used in keyword search only.',
  },
}

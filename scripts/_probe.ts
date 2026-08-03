(async () => {
  const root = 'file:///' + process.cwd().replace(/\\/g, '/') + '/';
  const checks = [
    'run.js',
    'auth.js',
    'sync-media.js',
    'sync-faq.js',
    'niche-analyst.js',
    'create-new-story.js',
    'upload-and-seo-media.js',
    'check-health.js',
  ];
  for (const c of checks) {
    try {
      const p = root + 'scripts/' + c;
      await import(p);
      console.log('OK   scripts/' + c);
    } catch (e: any) {
      console.log('FAIL scripts/' + c + ' :: ' + (e.message || '').split('\n')[0]);
    }
  }
})();

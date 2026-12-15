# Filter data

EasyList and EasyPrivacy are by The EasyList authors (https://easylist.to/).
The two .txt.gz files are gzip-compressed snapshots of the unmodified upstream lists. The compiled network and cosmetic rule database is an adaptation. Both the list data and that database are provided under Creative Commons Attribution-ShareAlike 3.0 Unported (https://creativecommons.org/licenses/by-sa/3.0/). See https://easylist.to/pages/licence.html and sources.json for origins, versions and hashes.

Elysium uses the Ghostery adblocker engine, MPL 2.0. Its source is available from https://github.com/ghostery/adblocker and https://www.npmjs.com/package/@ghostery/adblocker. The build pins the engine version in package.json and bundles its license alongside the database.

Run pnpm filters:update to fetch the latest lists from their original HTTPS sources. Review changes and run the test suites before committing updated snapshots. Ordinary builds use the checked-in snapshots and verify both hashes. Browsing does not cause list downloads or remote lookups.

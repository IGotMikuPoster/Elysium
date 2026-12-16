# Ad blocking lists

Elysium uses EasyList and EasyPrivacy to block requests and hide ads. The browser checks the rules on your computer. It doesn't send the addresses you visit to a filtering service or fetch new lists while you browse.

## Updating the lists

Builds use the two `.txt.gz` files in this folder. [sources.json](sources.json) records where each list came from and which version we ship.

To refresh both lists, run `pnpm filters:update` from the repository root. This downloads the originals from [EasyList](https://easylist.to/), updates the snapshots and rebuilds the app. Review the changes, then run `pnpm test` and `pnpm smoke` before committing both lists and `sources.json` together.

## Credits and licenses

The EasyList authors maintain EasyList and EasyPrivacy. We compress the original lists without editing them. The build adapts them into a database of network and cosmetic rules. The lists and the database are available under [Creative Commons Attribution-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-sa/3.0/). See [EasyList's license terms](https://easylist.to/pages/licence.html).

Elysium bundles [Ghostery's ad blocker](https://github.com/ghostery/adblocker) and its Mozilla Public License 2.0. [package.json](../package.json) pins the version of the [npm package](https://www.npmjs.com/package/@ghostery/adblocker).

const fs = require('fs');
const path = require('path');
const { BannerPlugin, Compilation, SourceMapDevToolPlugin, sources } = require('webpack');
const config = require('flarum-webpack-config')();

const mermaidChunk = 'forum/npm/mermaid';

function licenseText(directory) {
  const file = fs.readdirSync(directory).find((name) => /^licen[sc]e/i.test(name));

  return file && fs.readFileSync(path.join(directory, file), 'utf8').trim();
}

// Terser only collects the notices written inside the code, and most packages have none.
class BundledLicensesPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('BundledLicensesPlugin', (compilation) => {
      compilation.hooks.processAssets.tap({ name: 'BundledLicensesPlugin', stage: Compilation.PROCESS_ASSETS_STAGE_REPORT }, () => {
        const notices = compilation.getAsset(`${mermaidChunk}.js.LICENSE.txt`);

        if (!notices) return;

        const chunk = compilation.namedChunks.get(mermaidChunk);
        const modules = [...compilation.chunkGraph.getChunkModulesIterable(chunk)].flatMap((module) => module.modules ?? module);
        const directories = new Set(
          modules.map(({ resource }) => /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(resource)?.[0]).filter(Boolean)
        );

        const licenses = [...directories].map((directory) => {
          const { name, version, license } = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));

          return [`${name} ${version}`, license && `License: ${license}`, licenseText(directory)].filter(Boolean).join('\n\n');
        });

        compilation.updateAsset(
          notices.name,
          new sources.RawSource([notices.source.source(), ...licenses.sort()].join(`\n\n${'-'.repeat(80)}\n\n`) + '\n')
        );
      });
    });
  }
}

// Mermaid imports each diagram type lazily, but Flarum can only locate chunks
// imported from our own source. Keep all of Mermaid in the one chunk.
config.module.rules.push({ include: /node_modules/, parser: { dynamicImportMode: 'eager' } });

// Flarum parses the source map of every chunk it publishes, and Mermaid's is 12 MB.
config.devtool = false;

config.plugins.push(
  new SourceMapDevToolPlugin({
    filename: '[file].map',
    test: /\.js$/,
    exclude: `${mermaidChunk}.js`,
    namespace: config.output.devtoolNamespace,
  }),
  new BannerPlugin({
    banner: `Mermaid ${require('mermaid/package.json').version}\n\n${licenseText(path.dirname(require.resolve('mermaid/package.json')))}`,
    include: `${mermaidChunk}.js`,
    stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
  }),
  new BundledLicensesPlugin()
);

module.exports = config;

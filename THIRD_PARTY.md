# 第三方组件 · Third-party components

离线页面用 zstddec 0.1.0 内含的 WebAssembly 解码 Zstandard 压缩帧。网页已内嵌解码器及许可全文。使用时无需联网下载。命令行版使用 Node.js 自带的 Zstandard 支持。

The offline viewer embeds the unchanged WebAssembly payload from `dist/zstddec.modern.js` in [zstddec 0.1.0](https://registry.npmjs.org/zstddec/-/zstddec-0.1.0.tgz). The JavaScript integration in `web/worker.js` loads this payload locally. The CLI uses Node.js built-in Zstandard support.

| Item | Verification |
| --- | --- |
| npm archive SHA-256 | `12c9fe7fb1a751534485ba53b19a5987ccf68ebbcd24577b14c39bb300a17385` |
| Decoded WebAssembly | 29,232 bytes |
| WebAssembly SHA-256 | `67d12d34f82ef700ec3a3795a77590252858c70330908a87ed1e73efc268cb4b` |

The [original license notices](web/vendor/LICENSE.zstddec) cover zstddec (MIT) and Zstandard (BSD-3-Clause). They are also in [the embedded decoder](web/vendor/zstd.js) and in the generated HTML. Keep both notices with copies of the decoder.

以上许可适用于第三方组件。项目自有代码采用 [MIT 许可](LICENSE)。

These notices cover the third-party components. The original project code is available under the [MIT license](LICENSE).

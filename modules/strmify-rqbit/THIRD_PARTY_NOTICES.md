# Third-party notices

Strmify embeds [rqbit / librqbit](https://github.com/ikatson/rqbit), version 8.1.1,
by Igor Katson and contributors, licensed under Apache License 2.0.
The unmodified upstream license is included in [LICENSE-rqbit](./LICENSE-rqbit).
The bridge uses rqbit as a library; it does not include the desktop application
or its web UI. Rust dependencies retain their respective licenses.

The native bridge and library are built together by
[build-rqbit.sh](../../scripts/build-rqbit.sh). Review the generated Cargo.lock
and dependency licenses before distributing native binaries.

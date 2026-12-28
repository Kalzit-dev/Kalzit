## Improved

- Data sources reached over HTTP, such as Jira, Elasticsearch, Prometheus and Loki, are asked for
  compressed answers (gzip). Large results need much less of the line, which you notice most over
  VPN and other slow connections. The limit for the size of a result counts the unpacked size, as
  before.

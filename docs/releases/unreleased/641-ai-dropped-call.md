## Fixed

- An AI request that was closed while Kalzit was still checking its limits could stay counted against the day's token budget without an entry in the audit log. Such a request is now always settled and logged as cancelled, and it is not sent to the provider.

# Steps

1. Open `https://prince-timestamp-generator.vercel.app/` and copy the timestamp

- If for some reason you cannot open the website well, here is how the timestamp is created:

```
 useEffect(() => {
    const tick = () => {
      const now = new Date();
      const datePart = now
        .toISOString()
        .replace(/[-:T.Z]/g, "")
        .slice(0, 14);
      const milliseconds = String(now.getMilliseconds())
        .padStart(3, "0")
        .slice(0, 4);
      setTimestamp(datePart + milliseconds);
    };

    tick();
    const interval = setInterval(tick, 47);

    return () => clearInterval(interval);
  }, []);
```

- So mimic the output and then use the timestamp you'd get from this output

2. Make a folder inside `./Migrations/{timestamps}_file_name.sql`
3. Restart the server.

> The migration file would be applied automatically.

function getAlgeriaDate() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Algiers",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    }).formatToParts(new Date());

    const date = Object.fromEntries(
        parts.map(({ type, value }) => [type, value])
    );

    return `${date.day}-${date.month}-${date.year}`;
}

async function getPrayerTimes(req, res, next) {
    try {
        const currentDate = getAlgeriaDate();

        const url = new URL(
            `https://api.aladhan.com/v1/timingsByCity/${currentDate}`

        );
        url.search = new URLSearchParams({
            city: "Kerkera",
            country: "Algeria",
            method: "19",
        }).toString();

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Failed to fetch prayer times");
        }

        const result = await response.json();

        if (result.code !== 200 || !result.data?.timings) {
            throw new Error("Invalid prayer times response");
        }

        res.json({
            success: true,
            data: {
                currentDate,
                timings: result.data.timings,
            },
        });

    } catch (error) {
        next(error);
    }
}


module.exports = { getPrayerTimes };
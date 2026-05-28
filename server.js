import express from 'express';
import cors from 'cors';
import axios from 'axios';
import dotenv from 'dotenv';
import youtubedl from 'youtube-dl-exec';
import axiosRetry from 'axios-retry';

dotenv.config();

const app = express();

const PORT = 3000;

const streamCache = new Map();

const getStreamCache = (key) => {
    const data = streamCache.get(key);
    if (!data) return null;

    if (Date.now() > data.expires) {
        streamCache.delete(key);
        return null;
    }

    return data.url;
};

const setStreamCache = (key, url) => {
    streamCache.set(key, {
        url,
        expires: Date.now() + 1000 * 60 * 60 * 24
    });
};

app.use(cors());

app.use(express.json());

const TMDB_ACCESS_TOKEN =
    process.env.TMDB_ACCESS_TOKEN;

const tmdbClient =
    axios.create({

        baseURL:
            'https://api.themoviedb.org/3',

        headers: {

            Authorization:
                `Bearer ${TMDB_ACCESS_TOKEN}`,

            Accept:
                'application/json'

        },

        timeout: 60000

    });

const cache = new Map();

const getCache = (key) => {
    const data = cache.get(key);
    if (!data) return null;

    if (Date.now() > data.expiry) {
        cache.delete(key);
        return null;
    }

    return data.value;
};

const setCache = (key, value, ttl = 1000 * 60 * 5) => {
    cache.set(key, {
        value,
        expiry: Date.now() + ttl
    });
};

axiosRetry(
    tmdbClient,
    {
        retries: 3,

        retryDelay:
            axiosRetry.exponentialDelay,

        retryCondition:
            error =>

                error.code ===
                'ECONNRESET'

                ||

                error.code ===
                'ETIMEDOUT'

                ||

                axiosRetry.isNetworkOrIdempotentRequestError(
                    error
                )
    }
);

const getFullDetails =
    async (
        mediaType,
        id
    ) => {

        try {

            const response =
                await tmdbClient.get(
                    `/${mediaType}/${id}`,
                    {
                        params: {

                            append_to_response:
                                'videos,images'

                        }
                    }
                );

            return response.data;

        }

        catch (err) {

            console.log(
                err.message
            );

            return null;

        }

    };

const getSeasonEpisodes =
    async (
        tvId,
        seasonNumber
    ) => {

        try {

            const [
                seasonResponse,
                tvResponse
            ] = await Promise.all([

                tmdbClient.get(
                    `/tv/${tvId}/season/${seasonNumber}`
                ),

                tmdbClient.get(
                    `/tv/${tvId}`
                )

            ]);

            const episodes =
                seasonResponse.data.episodes || [];

            const tvBackdrop =
                tvResponse.data.backdrop_path

                    ? `https://image.tmdb.org/t/p/original${tvResponse.data.backdrop_path}`

                    : null;

            return episodes.map(
                ep => ({

                    id:
                        ep.id,

                    title:
                        ep.name,

                    episodeNumber:
                        ep.episode_number,

                    seasonNumber:
                        ep.season_number,

                    runtime:
                        ep.runtime,

                    airDate:
                        ep.air_date,


                    overview:
                        ep.overview,

                    episodeType:
                        ep.episode_type,

                    still:

                        ep.still_path

                            ? `https://image.tmdb.org/t/p/w780${ep.still_path}`

                            : null,

                    backdrop:
                        tvBackdrop,

                })
            );

        }

        catch (err) {

            console.log(
                err.message
            );

            return [];

        }

    };

const normalizeItem =
    async (
        item,
        index
    ) => {

        const mediaType =
            item.media_type;

        const isTV =
            mediaType === 'tv';

        const details =
            await getFullDetails(
                mediaType,
                item.id
            );

        const logos =
            details?.images?.logos || [];

        const logo =
            [...logos]

                .filter(
                    l =>
                        l.iso_639_1 === 'en'
                )

                .sort(
                    (a, b) =>
                        b.vote_average -
                        a.vote_average
                )[0]

            ||

            logos[0];

        const videos =
            details?.videos?.results || [];

        const trailer =
            videos.find(
                v =>

                    (
                        v.site === 'YouTube'

                        ||

                        v.site === 'Vimeo'
                    )

                    &&

                    (
                        v.type === 'Trailer'

                        ||

                        v.type === 'Teaser'
                    )

            );

        return {

            rank:
                index + 1,

            id:
                item.id,

            mediaType,

            title:

                isTV

                    ? item.name

                    : item.title,

            year:

                isTV

                    ? (

                        item.first_air_date

                            ? new Date(
                                item.first_air_date
                            ).getFullYear()

                            : 'N/A'

                    )

                    : (

                        item.release_date

                            ? new Date(
                                item.release_date
                            ).getFullYear()

                            : 'N/A'

                    ),

            rating:

                item.vote_average

                    ? Number(
                        item.vote_average.toFixed(
                            1
                        )
                    )

                    : 0,

            posterPath:

                item.poster_path

                    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`

                    : null,

            backdropPath:

                item.backdrop_path

                    ? `https://image.tmdb.org/t/p/original${item.backdrop_path}`

                    : null,

            overview:
                item.overview || "",

            logoUrl:

                logo

                    ? `https://image.tmdb.org/t/p/original${logo.file_path}`

                    : null,

            trailer:

                trailer

                    ? {

                        key:
                            trailer.key,

                        name:
                            trailer.name,

                        site:
                            trailer.site,

                        youtube:

                            trailer.site === 'YouTube'

                                ? `https://www.youtube.com/watch?v=${trailer.key}`

                                : null,

                        vimeo:

                            trailer.site === 'Vimeo'

                                ? `https://vimeo.com/${trailer.key}`

                                : null,

                        embed:

                            trailer.site === 'YouTube'

                                ? `https://www.youtube.com/embed/${trailer.key}`

                                : `https://player.vimeo.com/video/${trailer.key}`

                    }

                    : null,

            runtime:

                isTV

                    ? details?.episode_run_time?.[0] || null

                    : details?.runtime || null,

            genres: details?.genres?.map(g => g.name) || [],

            status:
                details?.status || null,

            releaseDate:
                details?.release_date || null,

            totalSeasons:
                details?.number_of_seasons || 0,

            totalEpisodes:
                details?.number_of_episodes || 0,

            seasons:

                isTV

                    ? await Promise.all(

                        (details?.seasons || []).map(
                            async season => {

                                const seasonData =
                                    await tmdbClient.get(
                                        `/tv/${item.id}/season/${season.season_number}`
                                    );

                                return {

                                    id:
                                        season.id,

                                    name:
                                        season.name,

                                    seasonNumber:
                                        season.season_number,

                                    episodeCount:
                                        season.episode_count,

                                    airDate:
                                        season.air_date,

                                    overview:
                                        season.overview,

                                    poster:

                                        season.poster_path

                                            ? `https://image.tmdb.org/t/p/w500${season.poster_path}`

                                            : null,

                                    episodes:

                                        seasonData.data.episodes.map(
                                            ep => ({

                                                id:
                                                    ep.id,

                                                title:
                                                    ep.name,

                                                episodeNumber:
                                                    ep.episode_number,

                                                seasonNumber:
                                                    ep.season_number,

                                                runtime:
                                                    ep.runtime,

                                                airDate:
                                                    ep.air_date,

                                                voteAverage:
                                                    ep.vote_average,

                                                voteCount:
                                                    ep.vote_count,

                                                overview:
                                                    ep.overview,

                                                still:

                                                    ep.still_path

                                                        ? `https://image.tmdb.org/t/p/w780${ep.still_path}`

                                                        : null,

                                                backdrop:

                                                    item.backdrop_path

                                                        ? `https://image.tmdb.org/t/p/original${item.backdrop_path}`

                                                        : null,

                                                productionCode:
                                                    ep.production_code,
                                            })
                                        )

                                };

                            }
                        )

                    )

                    : []

        };

    };

app.get(
    '/api/stream/:key',
    async (
        req,
        res
    ) => {

        try {

            const { key } =
                req.params;

            let cached =
                streamCache.get(
                    key
                );

            if (!cached) {

                const sourceUrl =

                    req.query.site === 'vimeo'

                        ? `https://vimeo.com/${key}`

                        : `https://www.youtube.com/watch?v=${key}`;

                const info =
                    await youtubedl(
                        sourceUrl,
                        {
                            dumpSingleJson:
                                true,

                            noWarnings:
                                true,

                            preferFreeFormats:
                                false,

                            format:
                                'best[ext=mp4]'
                        }
                    );

                const stream =
                    info.formats

                        ?.filter(
                            f =>

                                f.ext === 'mp4'

                                &&

                                f.vcodec !== 'none'

                                &&

                                f.acodec !== 'none'

                                &&

                                f.url
                        )

                        ?.sort(
                            (a, b) =>
                                (b.height || 0) -
                                (a.height || 0)
                        )[0];

                if (!stream?.url) {

                    return res
                        .status(404)
                        .json({
                            error:
                                'No playable stream found'
                        });

                }

                cached = {

                    url:
                        stream.url,

                    expires:
                        Date.now() +
                        1000 * 60 * 30

                };

                streamCache.set(
                    key,
                    cached
                );

            }

            if (
                cached.expires <
                Date.now()
            ) {

                streamCache.delete(
                    key
                );

                return res
                    .status(410)
                    .json({
                        error:
                            'Stream expired'
                    });

            }

            const response =
                await axios({

                    method:
                        'GET',

                    url:
                        cached.url,

                    responseType:
                        'stream',

                    headers: {

                        Range:
                            req.headers.range || '',

                        'User-Agent':
                            'Mozilla/5.0'

                    }

                });

            res.writeHead(
                response.status,
                {

                    ...response.headers,

                    'Access-Control-Allow-Origin':
                        '*',

                    'Cache-Control':
                        'public, max-age=3600'

                }
            );

            response.data.pipe(
                res
            );

        }

        catch (err) {

            console.log(
                err.message
            );

            res.status(500).json({
                error:
                    'Failed to stream trailer'
            });

        }

    }
);
app.get("/api/trending", async (req, res) => {
    try {
        const cacheKey = "trending";

        const cached = getCache(cacheKey);
        if (cached) return res.json(cached);

        const response = await tmdbClient.get("/trending/all/day", {
            params: {
                language: "en-US",
                include_adult: false
            }
        });

        const raw = response.data.results || [];

        const BASIC_BAD_KEYWORDS = [
            "sex",
            "sexual",
            "nudity",
            "addiction",
            "abuse",
            "escort",
            "stripper",
            "explicit"
        ];

        const filtered = raw.filter(
            item =>
                (item.media_type === "movie" || item.media_type === "tv") &&
                item.vote_average
        );

        const enriched = await Promise.all(
            filtered.map(async item => {
                try {
                    const details = await getFullDetails(item.media_type, item.id);

                    const genres =
                        details?.genres?.map(g => g.name.toLowerCase()) || [];

                    const text = (
                        `${item.title || item.name} ${item.overview || ""}`
                    ).toLowerCase();

                    const isBad =
                        BASIC_BAD_KEYWORDS.some(k => text.includes(k));

                    if (isBad) return null;

                    const logos = details?.images?.logos || [];

                    const logo =
                        logos.find(l => l.iso_639_1 === "en") ||
                        logos.find(l => l.iso_639_1 === null) ||
                        logos.sort(
                            (a, b) => (b.vote_average || 0) - (a.vote_average || 0)
                        )[0] ||
                        null;

                    return {
                        id: item.id,
                        mediaType: item.media_type,
                        title: item.media_type === "tv" ? item.name : item.title,

                        year:
                            item.media_type === "tv"
                                ? item.first_air_date
                                    ? new Date(item.first_air_date).getFullYear()
                                    : "N/A"
                                : item.release_date
                                    ? new Date(item.release_date).getFullYear()
                                    : "N/A",

                        rating: item.vote_average
                            ? Number(item.vote_average.toFixed(1))
                            : 0,

                        backdropPath: item.backdrop_path
                            ? `https://image.tmdb.org/t/p/original${item.backdrop_path}`
                            : null,

                        overview: item.overview || "",

                        logoUrl: logo
                            ? `https://image.tmdb.org/t/p/original${logo.file_path}`
                            : null,

                        genres
                    };
                } catch {
                    return null;
                }
            })
        );

        const results = enriched
            .filter(Boolean)
            .filter(m => m.rating >= 6.5)
            .slice(0, 10);

        const finalData = { results };

        setCache(cacheKey, finalData, 1000 * 60 * 10);

        res.json(finalData);

    } catch (err) {
        console.log(err.message);
        res.status(500).json({
            error: "Failed trending"
        });
    }
});

app.get('/proxy-image', async (req, res) => {
    try {
        const imageUrl = req.query.url;

        if (!imageUrl || typeof imageUrl !== 'string') {
            return res.status(400).send('Missing image url');
        }

        const response = await axios.get(imageUrl, {
            responseType: 'arraybuffer',
            headers: {
                'User-Agent': 'Mozilla/5.0',
                'Referer': 'https://www.themoviedb.org/'
            }
        });

        res.set('Access-Control-Allow-Origin', '*');
        res.set('Content-Type', response.headers['content-type']);
        res.send(response.data);

    } catch (err) {
        console.log('PROXY ERROR:', err.message);
        res.status(500).send(err.message);
    }
});
app.get('/api/netflix', async (req, res) => {

    try {

        const cacheKey =
            'netflix';

        const cached =
            getCache(cacheKey);

        if (cached)
            return res.json(cached);

        const response =
            await tmdbClient.get(
                '/discover/tv',
                {
                    params: {
                        language: 'en-US',
                        with_watch_providers: 8,
                        watch_region: 'IN',
                        with_watch_monetization_types: 'flatrate',
                        sort_by: 'popularity.desc'
                    }
                }
            );

        const raw =
            response.data.results || [];

        const results =
            await Promise.all(

                raw.slice(0, 20).map(
                    async item => {

                        const details =
                            await getFullDetails(
                                'tv',
                                item.id
                            );



                        return {

                            id:
                                item.id,

                            mediaType:
                                'tv',


                            posterPath:

                                item.poster_path

                                    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`

                                    : null,


                        };

                    }
                )

            );

        const finalData = {
            results
        };

        setCache(
            cacheKey,
            finalData,
            1000 * 60 * 10
        );

        res.json(finalData);

    }

    catch (err) {

        console.log(err.message);

        res.status(500).json({
            error: 'Failed'
        });

    }

});

app.get("/api/top-today", async (req, res) => {
    try {
        const cacheKey = "top_today";

        const cached = cache.get(cacheKey);
        if (cached) return res.json(cached);

        const [moviesRes, tvRes] = await Promise.all([
            tmdbClient.get("/movie/now_playing", {
                params: {
                    language: "en-US",
                    page: 1
                }
            }),
            tmdbClient.get("/tv/on_the_air", {
                params: {
                    language: "en-US",
                    page: 1
                }
            })
        ]);


        const formatMovie = async (item) => {

            return {
                id: item.id,
                mediaType: "movie",
                title: item.title,


                rating: item.vote_average ? +item.vote_average.toFixed(1) : 0,
                year: item.release_date
                    ? new Date(item.release_date).getFullYear()
                    : "N/A",
                poster:

                    item.poster_path

                        ? `https://image.tmdb.org/t/p/w500${item.poster_path}`

                        : null,
            };
        };

        const formatTv = async (item) => {

            return {
                id: item.id,
                mediaType: "tv",
                title: item.name,

                rating: item.vote_average ? +item.vote_average.toFixed(1) : 0,
                year: item.first_air_date
                    ? new Date(item.first_air_date).getFullYear()
                    : "N/A",
                poster:

                    item.poster_path

                        ? `https://image.tmdb.org/t/p/w500${item.poster_path}`

                        : null,
            };
        };

        const movies = (moviesRes.data.results || [])
            .filter(m => !m.adult && m.original_language === "en");

        const tvShows = (tvRes.data.results || [])
            .filter(t => t.original_language === "en");

        const formattedMovies = await Promise.all(
            movies.map(formatMovie)
        );

        const formattedTv = await Promise.all(
            tvShows.map(formatTv)
        );

        const merged = [...formattedMovies, ...formattedTv]
            .sort((a, b) => b.rating - a.rating)
            .slice(0, 10);

        const response = { results: merged };

        cache.set(cacheKey, response, 1000 * 60 * 5);

        res.json(response);

    } catch (err) {
        console.log("TOP_TODAY_ERROR:", err.message);

        res.status(500).json({
            error: "Failed top English content"
        });
    }
});

app.get('/api/type', async (req, res) => {
    try {
        const cacheKey = 'english_comedy_simple';

        const cached = getCache(cacheKey);
        if (cached) return res.json(cached);

        const response = await tmdbClient.get('/discover/movie', {
            params: {
                language: 'en-US',
                sort_by: 'popularity.desc',
                include_adult: false,
                with_genres: 35,
                with_original_language: 'en',
                page: 1
            }
        });

        const raw = (response.data.results || [])
            .filter(item =>
                item.poster_path &&
                item.vote_average >= 5
            )
            .slice(0, 20);

        const results = raw.map(item => ({
            id: Number(item.id),
            poster: item.poster_path
                ? `https://image.tmdb.org/t/p/original${item.poster_path}`
                : null
        }));

        const finalData = { results };

        setCache(cacheKey, finalData, 1000 * 60 * 10);

        return res.json(finalData);

    } catch (err) {
        console.log(err.message);
        return res.status(500).json({
            error: 'Failed comedy fetch'
        });
    }
});

app.get('/api/search', async (req, res) => {

    try {

        const query =
            req.query.q?.trim();

        if (!query || query.length < 2) {
            return res.json({
                results: []
            });
        }

        const cacheKey =
            `search_${query.toLowerCase()}`;

        const cached =
            getCache(cacheKey);

        if (cached) {
            return res.json(cached);
        }

        const response =
            await tmdbClient.get(
                '/search/multi',
                {
                    params: {
                        query,
                        language: 'en-US',
                        include_adult: false
                    }
                }
            );

        const results =
            (response.data.results || [])

                .filter(item =>

                    item.media_type === 'movie'

                    ||

                    item.media_type === 'tv'
                )

                .slice(0, 20)

                .map(item => ({

                    id:
                        item.id,

                    mediaType:
                        item.media_type,

                    'title':

                        item.media_type === 'tv'

                            ? item.name

                            : item.title,

                    rating:

                        item.vote_average

                            ? Number(
                                item.vote_average.toFixed(1)
                            )

                            : 0,

                    year:

                        item.media_type === 'tv'

                            ? (

                                item.first_air_date

                                    ? new Date(
                                        item.first_air_date
                                    ).getFullYear()

                                    : null

                            )

                            : (

                                item.release_date

                                    ? new Date(
                                        item.release_date
                                    ).getFullYear()

                                    : null

                            ),

                    overview:
                        item.overview,

                    poster:

                        item.poster_path

                            ? `https://image.tmdb.org/t/p/w300${item.poster_path}`

                            : null,

                    genres:
                        item.genre_ids || []

                }));

        const finalData = {
            results
        };

        setCache(
            cacheKey,
            finalData,
            1000 * 60 * 10
        );

        res.json(finalData);

    }

    catch (err) {

        console.log(err.message);

        res.status(500).json({
            error: 'Search failed'
        });

    }

});

app.get('/api/:type/:id', async (req, res) => {
    try {
        const { type, id } = req.params;

        if (type !== 'movie' && type !== 'tv') {
            return res.status(400).json({ error: 'Invalid media type' });
        }

        const key = `details_${type}_${id}`;
        const cached = getCache(key);
        if (cached) return res.json(cached);

        const response = await tmdbClient.get(`/${type}/${id}`, {
            params: {
                append_to_response: 'videos,images,credits',
                include_image_language: 'en,null'
            }
        });

        const data = response.data;

        const actors =
            (data.credits?.cast || [])

                .slice(0, 10)

                .map(actor => ({

                    id:
                        actor.id,

                    name:
                        actor.name,

                    character:
                        actor.character,

                    profile:
                        actor.profile_path
                            ? `https://image.tmdb.org/t/p/w300${actor.profile_path}`
                            : null,
                    backdrop:
                        data.backdrop_path
                            ? `https://image.tmdb.org/t/p/original${data.backdrop_path}`
                            : null,
                    poster:
                        data.poster_path
                            ? `https://image.tmdb.org/t/p/w500${data.poster_path}`
                            : null,

                }));

        const videos = data.videos?.results || [];

        const trailer = videos.find(v =>
            (v.site === 'YouTube' || v.site === 'Vimeo') &&
            (v.type === 'Trailer' || v.type === 'Teaser')
        );

        const logos = data.images?.logos || [];

        const logo =
            logos.find(l => l.iso_639_1 === 'en')
            || logos.find(l => l.iso_639_1 === null)
            || logos.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))[0]
            || null;

        let seasons = [];

        if (type === 'tv') {
            seasons = await Promise.all(
                (data.seasons || [])
                    .filter(s => s.season_number >= 0)
                    .map(async (season) => {
                        const seasonResponse = await tmdbClient.get(
                            `/tv/${id}/season/${season.season_number}`
                        );

                        return {
                            id: season.id,
                            name: season.name,
                            seasonNumber: season.season_number,
                            episodeCount: season.episode_count,
                            airDate: season.air_date,
                            overview: season.overview,
                            poster: season.poster_path
                                ? `https://image.tmdb.org/t/p/w500${season.poster_path}`
                                : null,
                            episodes: (seasonResponse.data.episodes || []).map(ep => ({
                                id: ep.id,
                                title: ep.name,
                                episodeNumber: ep.episode_number,
                                seasonNumber: ep.season_number,
                                runtime: ep.runtime,
                                airDate: ep.air_date,
                                voteAverage: ep.vote_average,
                                voteCount: ep.vote_count,
                                overview: ep.overview,
                                still: ep.still_path
                                    ? `https://image.tmdb.org/t/p/w780${ep.still_path}`
                                    : null,
                                backdrop: data.backdrop_path
                                    ? `https://image.tmdb.org/t/p/original${data.backdrop_path}`
                                    : null,
                                productionCode: ep.production_code,
                                poster:
                                    data.poster_path
                                        ? `https://image.tmdb.org/t/p/w500${data.poster_path}`
                                        : null,

                            }))
                        };
                    })
            );
        }

        const result = {
            id: data.id,

            mediaType: type,

            title:
                type === 'tv'
                    ? data.name
                    : data.title,

            overview: data.overview,

            backdrop:
                data.backdrop_path
                    ? `https://image.tmdb.org/t/p/original${data.backdrop_path}`
                    : null,

            status: data.status,

            rating: data.vote_average,

            genres:
                data.genres?.map(g => g.name) || [],

            year:
                type === 'tv'
                    ? (
                        data.first_air_date
                            ? new Date(data.first_air_date).getFullYear()
                            : null
                    )
                    : (
                        data.release_date
                            ? new Date(data.release_date).getFullYear()
                            : null
                    ),

            poster:
                data.poster_path
                    ? `https://image.tmdb.org/t/p/w500${data.poster_path}`
                    : null,

            runtime:
                type === 'tv'
                    ? data.episode_run_time?.[0] || null
                    : data.runtime || null,

            releaseDate:
                data.release_date || data.first_air_date,

            totalSeasons:
                data.number_of_seasons || 0,

            totalEpisodes:
                data.number_of_episodes || 0,

            logoUrl:
                logo
                    ? `https://image.tmdb.org/t/p/original${logo.file_path}`
                    : null,

            trailer,
            seasons,
            actors,
        };

        setCache(key, result, 1000 * 60 * 30);

        res.json(result);
    } catch (err) {
        console.log(err.message);
        res.status(500).json({ error: 'Failed to fetch media details' });
    }
});


app.post('/api/continue', async (req, res) => {

    try {

        const items = req.body.items || [];

        const results = await Promise.all(

            items.map(async (item) => {

                try {

                    const response =
                        await tmdbClient.get(
                            `/${item.mediaType}/${item.id}`,
                            {
                                params: {
                                    append_to_response: 'images'
                                }
                            }
                        );

                    const data =
                        response.data;

                    const logos =
                        data.images?.logos || [];

                    const logo =

                        logos.find(
                            l => l.iso_639_1 === 'en'
                        )

                        ||

                        logos.find(
                            l => l.iso_639_1 === null
                        )

                        ||

                        logos[0];

                    return {

                        id:
                            data.id,

                        mediaType:
                            item.mediaType,

                        title:

                            item.mediaType === 'tv'

                                ? data.name

                                : data.title,

                        year:

                            item.mediaType === 'tv'

                                ? (
                                    data.first_air_date
                                        ? new Date(
                                            data.first_air_date
                                        ).getFullYear()
                                        : null
                                )

                                : (
                                    data.release_date
                                        ? new Date(
                                            data.release_date
                                        ).getFullYear()
                                        : null
                                ),

                        rating:
                            data.vote_average
                                ? Number(
                                    data.vote_average.toFixed(1)
                                )
                                : 0,

                        backdrop:

                            data.backdrop_path

                                ? `https://image.tmdb.org/t/p/original${data.backdrop_path}`

                                : null,

                        poster:

                            data.poster_path

                                ? `https://image.tmdb.org/t/p/w500${data.poster_path}`

                                : null,

                        logoUrl:

                            logo

                                ? `https://image.tmdb.org/t/p/original${logo.file_path}`

                                : null,

                        progress:
                            item.progress,

                        season:
                            item.season,

                        episode:
                            item.episode

                    };

                }

                catch {

                    return null;

                }

            })

        );

        res.json({

            results:
                results.filter(Boolean)

        });

    }

    catch (err) {

        console.log(err.message);

        res.status(500).json({
            error: 'Failed continue fetch'
        });

    }

});

process.on(
    'unhandledRejection',
    console.error
);

process.on(
    'uncaughtException',
    console.error
);

app.listen(
    PORT,
    '0.0.0.0',
    () => {

        console.log(
            `[Aethel Backend] Running on port ${PORT}`
        );

    }
);
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;
use tauri::State;

/// A user-selectable Minecraft release and the numeric DataVersion written by
/// modern Java schematic formats.  The release name is kept as the stable UI
/// value; callers should use `id` when writing NBT.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GameVersionOption {
    pub name: String,
    pub id: i32,
}

/// Representative releases where the Java block-state registry changed.
///
/// Patch releases which do not alter the registry are intentionally omitted.
/// The latest stable release found in `VersionData` is appended below so the
/// list remains useful when the bundled DataVersion table is updated.
const BLOCK_STATE_CHANGE_RELEASES: &[(&str, i32)] = &[
    ("1.7.10", 5),
    ("1.8.9", 47),
    ("1.9.4", 184),
    ("1.10.2", 512),
    ("1.11.2", 922),
    ("1.12.2", 1343),
    ("1.13.2", 1631),
    ("1.14.4", 1976),
    ("1.15.2", 2230),
    ("1.16.1", 2567),
    ("1.17.1", 2730),
    ("1.18.2", 2975),
    ("1.19.4", 3337),
    ("1.20.1", 3465),
    ("1.20.4", 3700),
    ("1.21.1", 3955),
    ("1.21.3", 4082),
    ("1.21.4", 4189),
    ("1.21.5", 4325),
    ("1.21.6", 4435),
    ("1.21.8", 4440),
    ("1.21.9", 4554),
    ("1.21.11", 4671),
];

fn release_version(name: &str) -> Option<(u32, u32, u32)> {
    let mut parts = name.strip_prefix("1.")?.split('.');
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    if parts.next().is_some() || name.contains('-') {
        return None;
    }
    Some((1, minor, patch))
}

fn in_release_range(
    name: &str,
    minimum: (u32, u32, u32),
    maximum: Option<(u32, u32, u32)>,
) -> bool {
    let Some(version) = release_version(name) else {
        return false;
    };
    version >= minimum && maximum.is_none_or(|maximum| version <= maximum)
}

#[derive(Debug, Clone, Hash, Eq, PartialEq, Serialize, Deserialize)]
pub struct VersionData {
    pub name_to_id: BTreeMap<Arc<str>, i32>,
    pub id_to_name: BTreeMap<i32, Arc<str>>,
}

impl VersionData {
    pub fn new() -> Self {
        let raw_data = "
            1.21.11 4671
            1.21.9 4554
            25w32a	4536
            25w31a	4534
            1.21.8	4440
            1.21.8-rc1	4439
            1.21.7	4438
            1.21.7-rc2	4437
            1.21.7-rc1	4436
            1.21.6	4435
            1.21.6-rc1	4434
            1.21.6-pre4	4433
            1.21.6-pre3	4432
            1.21.6-pre2	4431
            1.21.6-pre1	4430
            25w21a	4429
            25w20a	4428
            25w19a	4427
            25w18a	4426
            25w17a	4425
            25w16a	4423
            25w15a	4422
            1.21.5	4325
            1.21.5-rc2	4324
            1.21.5-rc1	4323
            1.21.5-pre3	4322
            1.21.5-pre2	4321
            1.21.5-pre1	4320
            25w10a	4319
            25w09b	4318
            25w09a	4317
            25w08a	4316
            25w07a	4315
            25w06a	4313
            25w05a	4310
            25w04a	4308
            25w03a	4304
            25w02a	4298
            1.21.4	4189
            1.21.4-rc3	4188
            1.21.4-rc2	4186
            1.21.4-rc1	4184
            1.21.4-pre3	4183
            1.21.4-pre2	4182
            1.21.4-pre1	4179
            24w46a	4178
            24w45a	4177
            24w44a	4174
            1.21.3	4082
            1.21.2	4080
            1.21.2-rc2	4079
            1.21.2-rc1	4078
            1.21.2-pre5	4077
            1.21.2-pre4	4076
            1.21.2-pre3	4075
            1.21.2-pre2	4074
            1.21.2-pre1	4073
            24w40a	4072
            24w39a	4069
            24w38a	4066
            24w37a	4065
            24w36a	4063
            24w35a	4062
            24w34a	4060
            24w33a	4058
            1.21.1	3955
            1.21.1-rc1	3954
            1.21	3953
            1.21-rc1	3952
            1.21-pre4	3951
            1.21-pre3	3950
            1.21-pre2	3949
            1.21-pre1	3948
            24w21b	3947
            24w21a	3946
            24w20a	3944
            24w19b	3942
            24w19a	3941
            24w18a	3940
            1.20.6	3839
            1.20.6-rc1	3838
            1.20.5	3837
            1.20.5-rc3	3836
            1.20.5-rc2	3835
            1.20.5-rc1	3834
            1.20.5-pre4	3832
            1.20.5-pre3	3831
            1.20.5-pre2	3830
            1.20.5-pre1	3829
            24w14a	3827
            24w13a	3826
            24w12a	3824
            24w11a	3823
            24w10a	3821
            24w09a	3819
            24w07a	3817
            24w06a	3815
            24w05b	3811
            24w05a	3809
            24w04a	3806
            24w03b	3805
            24w03a	3804
            23w51b	3802
            23w51a	3801
            1.20.4	3700
            1.20.4-rc1	3699
            1.20.3	3698
            1.20.3-rc1	3697
            1.20.3-pre4	3696
            1.20.3-pre3	3695
            1.20.3-pre2	3694
            1.20.3-pre1	3693
            23w46a	3691
            23w45a	3690
            23w44a	3688
            23w43b	3687
            23w43a	3686
            23w42a	3684
            23w41a	3681
            23w40a	3679
            1.20.2	3578
            1.20.2-rc2	3577
            1.20.2-rc1	3576
            1.20.2-pre4	3575
            1.20.2-pre3	3574
            1.20.2-pre2	3573
            1.20.2-pre1	3572
            23w35a	3571
            23w33a	3570
            23w32a	3569
            23w31a	3567
            1.20.1	3465
            1.20.1-rc1	3464
            1.20	3463
            1.20-rc1	3462
            1.20-pre7	3461
            1.20-pre6	3460
            1.20-pre5	3458
            1.20-pre4	3457
            1.20-pre3	3456
            1.20-pre2	3455
            1.20-pre1	3454
            23w18a	3453
            23w17a	3452
            23w16a	3449
            23w14a	3445
            23w13a	3443
            23w12a	3442
            1.19.4	3337
            1.19.4-rc3	3336
            1.19.4-rc2	3335
            1.19.4-rc1	3334
            1.19.4-pre4	3333
            1.19.4-pre3	3332
            1.19.4-pre2	3331
            1.19.4-pre1	3330
            23w07a	3329
            23w06a	3326
            23w05a	3323
            23w04a	3321
            23w03a	3320
            1.19.3	3218
            1.19.3-rc3	3217
            1.19.3-rc2	3216
            1.19.3-rc1	3215
            1.19.3-pre3	3213
            1.19.3-pre2	3212
            1.19.3-pre1	3211
            22w46a	3210
            22w45a	3208
            22w44a	3207
            22w43a	3206
            22w42a	3205
            1.19.2	3120
            1.19.2-rc2	3119
            1.19.2-rc1	3118
            1.19.1	3117
            1.19.1-rc3	3116
            1.19.1-rc2	3115
            1.19.1-pre6	3114
            1.19.1-pre5	3113
            1.19.1-pre4	3112
            1.19.1-pre3	3111
            1.19.1-pre2	3110
            1.19.1-rc1	3109
            1.19.1-pre1	3107
            22w24a	3106
            1.19	3105
            1.19-rc2	3104
            1.19-rc1	3103
            1.19-pre5	3102
            1.19-pre4	3101
            1.19-pre3	3100
            1.19-pre2	3099
            1.19-pre1	3098
            22w19a	3096
            22w18a	3095
            22w17a	3093
            22w16b	3092
            22w16a	3091
            22w15a	3089
            22w14a	3088
            22w13a	3085
            22w12a	3082
            22w11a	3080
            1.19-exp1	3066
            1.18.2	2975
            1.18.2-rc1	2974
            1.18.2-pre3	2973
            1.18.2-pre2	2972
            1.18.2-pre1	2971
            22w07a	2969
            22w06a	2968
            22w05a	2967
            22w03a	2966
            1.18.1	2865
            1.18.1-rc3	2864
            1.18.1-rc2	2863
            1.18.1-rc1	2862
            1.18.1-pre1	2861
            1.18	2860
            1.18-rc4	2859
            1.18-rc3	2858
            1.18-rc2	2857
            1.18-rc1	2856
            1.18-pre8	2855
            1.18-pre7	2854
            1.18-pre6	2853
            1.18-pre5	2851
            1.18-pre4	2850
            1.18-pre3	2849
            1.18-pre2	2848
            1.18-pre1	2847
            21w44a	2845
            21w43a	2844
            21w42a	2840
            21w41a	2839
            21w40a	2838
            21w39a	2836
            21w38a	2835
            21w37a	2834
            1.18-exp7	2831
            1.18-exp6	2830
            1.18-exp5	2829
            1.18-exp4	2828
            1.18-exp3	2827
            1.18-exp2	2826
            1.18-exp1	2825
            1.17.1	2730
            1.17.1-rc2	2729
            1.17.1-rc1	2728
            1.17.1-pre3	2727
            1.17.1-pre2	2726
            1.17.1-pre1	2725
            1.17	2724
            1.17-rc2	2723
            1.17-rc1	2722
            1.17-pre5	2721
            1.17-pre4	2720
            1.17-pre3	2719
            1.17-pre2	2718
            1.17-pre1	2716
            21w20a	2715
            21w19a	2714
            21w18a	2713
            21w17a	2712
            21w16a	2711
            21w15a	2709
            21w14a	2706
            21w13a	2705
            21w11a	2703
            21w10a	2699
            21w08b	2698
            21w08a	2697
            21w07a	2695
            21w06a	2694
            21w05b	2692
            21w05a	2690
            21w03a	2689
            20w51a	2687
            20w49a	2685
            20w48a	2683
            20w46a	2682
            20w45a	2681
            Combat Test 8c	2707
            Combat Test 8b	2706
            Combat Test 8	2705
            Combat Test 7c	2704
            Combat Test 7b	2703
            Combat Test 7	2702
            Combat Test 6	2701
            1.16.5	2586
            1.16.5-rc1	2585
            1.16.4	2584
            1.16.4-rc1	2583
            1.16.4-pre2	2582
            1.16.4-pre1	2581
            1.16.3	2580
            1.16.3-rc1	2579
            1.16.2	2578
            1.16.2-rc2	2577
            1.16.2-rc1	2576
            1.16.2-pre3	2575
            1.16.2-pre2	2574
            1.16.2-pre1	2573
            20w30a	2572
            20w29a	2571
            20w28a	2570
            20w27a	2569
            1.16.1	2567
            1.16	2566
            1.16-rc1	2565
            1.16-pre8	2564
            1.16-pre7	2563
            1.16-pre6	2562
            1.16-pre5	2561
            1.16-pre4	2560
            1.16-pre3	2559
            1.16-pre2	2557
            1.16-pre1	2556
            20w22a	2555
            20w21a	2554
            20w20b	2537
            20w20a	2536
            20w19a	2534
            20w18a	2532
            20w17a	2529
            20w16a	2526
            20w15a	2525
            20w14a	2524
            20w13b	2521
            20w13a	2520
            20w12a	2515
            20w11a	2513
            20w10a	2512
            20w09a	2510
            20w08a	2507
            20w07a	2506
            20w06a	2504
            Combat Test 5	2321
            Combat Test 4	2320
            1.15.2	2230
            1.15.2-pre2	2229
            1.15.2-pre1	2228
            1.15.1	2227
            1.15.1-pre1	2226
            1.15	2225
            1.15-pre7	2224
            1.15-pre6	2223
            1.15-pre5	2222
            1.15-pre4	2221
            1.15-pre3	2220
            1.15-pre2	2219
            1.15-pre1	2218
            19w46b	2217
            19w46a	2216
            19w45b	2215
            19w45a	2214
            19w44a	2213
            19w42a	2212
            19w41a	2210
            19w40a	2208
            19w39a	2207
            19w38b	2206
            19w38a	2205
            19w37a	2204
            19w36a	2203
            19w35a	2201
            19w34a	2200
            Combat Test 3	2069
            Combat Test 2	2068
            1.14.3 - Combat Test	2067
            1.14.4	1976
            1.14.4-pre7	1975
            1.14.4-pre6	1974
            1.14.4-pre5	1973
            1.14.4-pre4	1972
            1.14.4-pre3	1971
            1.14.4-pre2	1970
            1.14.4-pre1	1969
            1.14.3	1968
            1.14.3-pre4	1967
            1.14.3-pre3	1966
            1.14.3-pre2	1965
            1.14.3-pre1	1964
            1.14.2	1963
            1.14.2-pre4	1962
            1.14.2-pre3	1960
            1.14.2-pre2	1959
            1.14.2-pre1	1958
            1.14.1	1957
            1.14.1-pre2	1956
            1.14.1-pre1	1955
            1.14	1952
            1.14-pre5	1951
            1.14-pre4	1950
            1.14-pre3	1949
            1.14-pre2	1948
            1.14-pre1	1947
            19w14b	1945
            19w14a	1944
            19w13b	1943
            19w13a	1942
            19w12b	1941
            19w12a	1940
            19w11b	1938
            19w11a	1937
            19w09a	1935
            19w08b	1934
            19w08a	1933
            19w07a	1932
            19w06a	1931
            19w05a	1930
            19w04b	1927
            19w04a	1926
            19w03c	1924
            19w03b	1923
            19w03a	1922
            19w02a	1921
            18w50a	1919
            18w49a	1916
            18w48b	1915
            18w48a	1914
            18w47b	1913
            18w47a	1912
            18w46a	1910
            18w45a	1908
            18w44a	1907
            18w43c	1903
            18w43b	1902
            18w43a	1901
            1.13.2	1631
            1.13.2-pre2	1630
            1.13.2-pre1	1629
            1.13.1	1628
            1.13.1-pre2	1627
            1.13.1-pre1	1626
            18w33a	1625
            18w32a	1623
            18w31a	1622
            18w30b	1621
            18w30a	1620
            1.13	1519
            1.13-pre10	1518
            1.13-pre9	1517
            1.13-pre8	1516
            1.13-pre7	1513
            1.13-pre6	1512
            1.13-pre5	1511
            1.13-pre4	1504
            1.13-pre3	1503
            1.13-pre2	1502
            1.13-pre1	1501
            18w22c	1499
            18w22b	1498
            18w22a	1497
            18w21b	1496
            18w21a	1495
            18w20c	1493
            18w20b	1491
            18w20a	1489
            18w19b	1485
            18w19a	1484
            18w16a	1483
            18w15a	1482
            18w14b	1481
            18w14a	1479
            18w11a	1478
            18w10d	1477
            18w10c	1476
            18w10b	1474
            18w10a	1473
            18w09a	1472
            18w08b	1471
            18w08a	1470
            18w07c	1469
            18w07b	1468
            18w07a	1467
            18w06a	1466
            18w05a	1464
            18w03b	1463
            18w03a	1462
            18w02a	1461
            18w01a	1459
            17w50a	1457
            17w49b	1455
            17w49a	1454
            17w48a	1453
            17w47b	1452
            17w47a	1451
            17w46a	1449
            17w45b	1448
            17w45a	1447
            17w43b	1445
            17w43a	1444
            1.12.2	1343
            1.12.2-pre2	1342
            1.12.2-pre1	1341
            1.12.1	1241
            1.12.1-pre1	1240
            17w31a	1239
            1.12	1139
            1.12-pre7	1138
            1.12-pre6	1137
            1.12-pre5	1136
            1.12-pre4	1135
            1.12-pre3	1134
            1.12-pre2	1133
            1.12-pre1	1132
            17w18b	1131
            17w18a	1130
            17w17b	1129
            17w17a	1128
            17w16b	1127
            17w16a	1126
            17w15a	1125
            17w14a	1124
            17w13b	1123
            17w13a	1122
            17w06a	1022
            1.11.2	922
            1.11.1	921
            16w50a	920
            1.11	819
            1.11-pre1	818
            16w44a	817
            16w43a	816
            16w42a	815
            16w41a	814
            16w40a	813
            16w39c	812
            16w39b	811
            16w39a	809
            16w38a	807
            16w36a	805
            16w35a	803
            16w33a	802
            16w32b	801
            16w32a	800
            1.10.2	512
            1.10.1	511
            1.10	510
            1.10-pre2	507
            1.10-pre1	506
            16w21b	504
            16w21a	503
            16w20a	501
            1.9.4	184
            1.9.3	183
            1.9.3-pre3	182
            1.9.3-pre2	181
            1.9.3-pre1	180
            16w15b	179
            16w15a	178
            16w14a	177
            1.9.2	176
            1.9.1	175
            1.9.1-pre3	172
            1.9.1-pre2	171
            1.9.1-pre1	170
            1.9	169
            1.9-pre4	168
            1.9-pre3	167
            1.9-pre2	165
            1.9-pre1	164
            16w07b	163
            16w07a	162
            16w06a	161
            16w05b	160
            16w05a	159
            16w04a	158
            16w03a	157
            16w02a	156
            15w51b	155
            15w51a	154
            15w50a	153
            15w49b	152
            15w49a	151
            15w47c	150
            15w47b	149
            15w47a	148
            15w46a	146
            15w45a	145
            15w44b	143
            15w44a	142
            15w43c	141
            15w43b	140
            15w43a	139
            15w42a	138
            15w41b	137
            15w41a	136
            15w40b	134
            15w40a	133
            15w39c	132
            15w39b	131
            15w39a	130
            15w38b	129
            15w38a	128
            15w37a	127
            15w36d	126
            15w36c	125
            15w36b	124
            15w36a	123
            15w35e	122
            15w35d	121
            15w35c	120
            15w35b	119
            15w35a	118
            15w34d	117
            15w34c	116
            15w34b	115
            15w34a	114
            15w33c	112
            15w33b	111
            15w33a  111
            15w32c	104
            15w32b	103
            15w32a	100
            ";
        let mut name_to_id = BTreeMap::new();
        let mut id_to_name = BTreeMap::new();

        for line in raw_data.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let mut parts = line.split_whitespace();
            if let (Some(name), Some(id_str)) = (parts.next(), parts.next()) {
                if let Ok(id) = id_str.parse::<i32>() {
                    let name: Arc<str> = Arc::from(name);
                    name_to_id.insert(name.clone(), id);
                    id_to_name.insert(id, name);
                }
            }
        }
        Self {
            name_to_id,
            id_to_name,
        }
    }
    pub fn get_id(&self, name: &str) -> Option<i32> {
        self.name_to_id.get(name).copied()
    }

    pub fn get_name(&self, id: i32) -> Option<&Arc<str>> {
        self.id_to_name.get(&id)
    }

    pub fn game_version_id(&self, name: &str) -> Option<i32> {
        self.get_id(name).or_else(|| {
            BLOCK_STATE_CHANGE_RELEASES
                .iter()
                .find_map(|(release, id)| (*release == name).then_some(*id))
        })
    }

    /// Return selectable game versions for a schematic format.
    ///
    /// `schematic_type` uses the application's format ids: 3 is modern
    /// WorldEdit `.schem`, 6 is legacy MCEdit `.schematic`, and 1/2 are the
    /// vanilla structure and Litematica formats.  A WorldEdit subtype of 1 is
    /// the older wrapped `.schem` representation and accepts the legacy
    /// 1.7.10 boundary; subtype 0 follows the modern `.schem` boundary.
    pub fn game_versions_for_format(
        &self,
        schematic_type: i32,
        schematic_sub_type: i32,
    ) -> Vec<GameVersionOption> {
        let (minimum, maximum) = match schematic_type {
            7 => ((1, 20, 1), None),
            6 => ((1, 7, 10), Some((1, 12, 2))),
            3 if schematic_sub_type == 1 => ((1, 7, 10), None),
            4 if schematic_sub_type == 2 => ((1, 12, 2), Some((1, 12, 2))),
            4 if schematic_sub_type == 1 => ((1, 14, 4), Some((1, 19, 4))),
            4 if schematic_sub_type == 0 => ((1, 20, 1), None),
            1 | 2 | 3 => ((1, 12, 2), None),
            _ => return Vec::new(),
        };

        let mut versions = Vec::new();
        for (name, fallback_id) in BLOCK_STATE_CHANGE_RELEASES {
            if !in_release_range(name, minimum, maximum) {
                continue;
            }
            let id = self.game_version_id(name).unwrap_or(*fallback_id);
            versions.push(GameVersionOption {
                name: (*name).to_string(),
                id,
            });
        }

        // Only advertise releases with a bundled compatibility table. A
        // known DataVersion alone is not evidence that conversion is supported.
        let latest = self
            .name_to_id
            .keys()
            .filter_map(|name| {
                let version = release_version(name)?;
                (in_release_range(name, minimum, maximum)
                    && super::java_block_states::data_version(name).is_some())
                    .then_some((version, name))
            })
            .max_by_key(|(version, _)| *version);
        if let Some((_, name)) = latest {
            if !versions.iter().any(|version| version.name == name.as_ref()) {
                if let Some(id) = self.get_id(name) {
                    versions.push(GameVersionOption {
                        name: name.to_string(),
                        id,
                    });
                }
            }
        }

        versions.sort_by_key(|version| release_version(&version.name));
        versions
    }

    /// Resolve an arbitrary DataVersion to the closest selectable release for
    /// a schematic format.  Minecraft emits DataVersions for snapshots and
    /// patch releases too, while the UI intentionally exposes only registry
    /// boundaries.  Choosing the greatest boundary not newer than the input
    /// keeps an imported schematic on a stable, selectable option.
    pub fn game_version_for_data_version(
        &self,
        schematic_type: i32,
        schematic_sub_type: i32,
        data_version: i32,
    ) -> Option<GameVersionOption> {
        let versions = self.game_versions_for_format(schematic_type, schematic_sub_type);
        versions
            .iter()
            .filter(|version| version.id <= data_version)
            .max_by_key(|version| version.id)
            .cloned()
            .or_else(|| versions.first().cloned())
    }
}

#[tauri::command]
pub fn get_schematic_game_versions(
    versions_data: State<'_, VersionData>,
    schematic_type: i32,
    schematic_sub_type: i32,
) -> Vec<GameVersionOption> {
    versions_data.game_versions_for_format(schematic_type, schematic_sub_type)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_ranges_follow_file_extensions() {
        let versions = VersionData::new();
        let legacy = versions.game_versions_for_format(6, -1);
        assert_eq!(
            legacy.first().map(|version| version.name.as_str()),
            Some("1.7.10")
        );
        assert_eq!(legacy.first().map(|version| version.id), Some(5));
        assert_eq!(
            legacy.last().map(|version| version.name.as_str()),
            Some("1.12.2")
        );

        let modern = versions.game_versions_for_format(3, 0);
        assert_eq!(
            modern.first().map(|version| version.name.as_str()),
            Some("1.12.2")
        );
        assert!(
            modern
                .last()
                .is_some_and(|version| version.name.starts_with("1."))
        );

        let builder = versions.game_versions_for_format(4, 2);
        assert_eq!(builder.len(), 1);
        assert_eq!(versions.game_versions_for_format(4, 0)[0].id, 3465);
        assert_eq!(
            builder.first().map(|version| version.name.as_str()),
            Some("1.12.2")
        );

        let wrapped = versions.game_versions_for_format(3, 1);
        assert_eq!(
            wrapped.first().map(|version| version.name.as_str()),
            Some("1.7.10")
        );
    }

    #[test]
    fn prereleases_are_not_user_selectable() {
        let versions = VersionData::new();
        let modern = versions.game_versions_for_format(1, -1);
        assert!(modern.iter().all(|version| !version.name.contains('-')));
        assert!(modern.windows(2).all(|pair| pair[0].id <= pair[1].id));
    }

    #[test]
    fn resolves_patch_data_versions_to_registry_boundaries() {
        let versions = VersionData::new();
        let selected = versions
            .game_version_for_data_version(1, -1, 3578)
            .expect("a modern version should be selectable");
        assert_eq!(selected.name, "1.20.1");
        assert_eq!(selected.id, 3465);

        let latest = versions
            .game_version_for_data_version(1, -1, i32::MAX)
            .expect("latest stable version should be selectable");
        assert!(latest.name.starts_with("1."));
    }
}

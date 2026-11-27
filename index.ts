import { Client, GatewayIntentBits, ActivityType, EmbedBuilder } from 'discord.js';
import * as dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { recommend } from './solvedac.js';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL as string;
const supabaseKey = process.env.SUPABASE_KEY as string;
const o1AccessKey = process.env.O1_DB_ACCESS_KEY;
if (!o1AccessKey) throw new Error('O1_DB_ACCESS_KEY is missing from .env');
const supabase = createClient(supabaseUrl, supabaseKey, { global: { headers: { "x-o1-club-key": o1AccessKey } } });

const client = new Client({
    allowedMentions: { parse: [], repliedUser: false },
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});

function convertTier(level: number): string {
    if (level <= 0) return "Unrated";
    const colors = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ruby", "Master"];
    const colorIdx = Math.floor((level - 1) / 5);
    const rank = 5 - ((level - 1) % 5);
    if (colorIdx > 5) return "Master";
    return `${colors[colorIdx]} ${rank}`;
}

// 👇 솔브닥 전용 통신 함수를 아예 따로 만들었습니다! (위장 + JSON 변환 완벽 처리)
// 👇 완벽하게 브라우저로 위장한 솔브닥 전용 통신 함수
// 👇 axios를 사용하도록 완전히 개조된 통신 함수!
// 👇 사람인 척 위장하지 않고, 당당하게 봇임을 밝히는 통신 함수!
client.once('ready', () => {
    console.log(`✅ 에닉 시스템 가동 준비 완료: ${client.user?.tag}`);
    client.user?.setActivity({
        name: '시스템 관리 가동 중..',
        type: ActivityType.Watching,
    });
});
// 🚨👆 여기까지 👆🚨

client.on('messageCreate', async (message) => {
    if (message.author.bot) return;

    const args = message.content.trim().split(/ +/);
    const command = args.shift();
    const protectedCommands=["!조회","!문제추천","!추천","!전체목록","!전체출력","!랭킹","!명예의전당"];
    if (command && protectedCommands.includes(command)) {
        const guild=process.env.O1_GUILD_ID?.trim();
        const channels=(process.env.O1_ALLOWED_CHANNEL_IDS??"").split(",").map(x=>x.trim());
        if (!guild || message.guildId!==guild || !channels.includes(message.channelId))
            return message.reply("허가된 동아리 비공개 채널에서만 사용할 수 있습니다.");
    }

    if (command === '!안녕') {
        message.reply('안녕하십니까. 저는 디스코드 서버 관리 A.I. 에닉입니다.');
    }

    if(command == '!사용방법' || command == '!사용법'){
        message.reply('[사용방법]\n1. !조회 xxxxx: 해당 학번의 학생 정보를 출력합니다.\n2. !문제추천 xxxxx or !추천 xxxxx: 해당 학번의 학생의 티어 정보를 분석해 문제를 추천해드립니다. 풀지 않은 문제들로만 구성합니다.\n3. !전체목록 or !전체출력: 등록된 학생 명단을 전부 출력합니다.\n4. !랭킹 or !명예의 전당: 랭킹별로 학생들 등수를 출력합니다. 자신의 위치를 파악해보십시오.')
    }

    // 🎯 1. 시민 조회 기능
    if (command === '!조회') {
        if (args.length === 0) return message.reply('⚠️ 오류: 조회할 학번을 입력하십시오.');

        const studentId = args[0].replace(/[^0-9]/g, '');
        if (!studentId) return message.reply('⚠️ 오류: 학번은 숫자로 입력해 주십시오.');

        const { data, error } = await supabase.from('students').select('student_id,name,baekjoon_id,solved_ac_tier').eq('student_id', parseInt(studentId)).single();

        if (error || !data) return message.reply(`❌ 해당 학번(${studentId})의 학생을 찾을 수 없습니다.`);

        const embed = new EmbedBuilder()
            .setColor('#0099ff')
            .setTitle(`[학생 정보] ${data.name}`)
            .addFields(
                { name: '백준 ID', value: data.baekjoon_id, inline: true },
                { name: '저장된 티어', value: `**${data.solved_ac_tier}**`, inline: true }
            )
            .setURL(`https://solved.ac/profile/${data.baekjoon_id}`)
            .setTimestamp();

        message.reply({ embeds: [embed] });
    }

    // 🎯 2. 맞춤 작전(문제) 추천 기능
    if (command === '!문제추천' || command === '!추천') {
        if (args.length === 0) return message.reply('⚠️ 오류: 문제를 추천할 학생의 학번을 입력하십시오.');

        const studentId = args[0].replace(/[^0-9]/g, '');
        if (!studentId) return message.reply('⚠️ 오류: 학번은 숫자로 입력해 주십시오.');

        const { data, error } = await supabase.from('students').select('student_id,name,baekjoon_id,solved_ac_tier').eq('student_id', parseInt(studentId)).single();
        if (error || !data) return message.reply(`❌ 해당 학번(${studentId})의 학생을 찾을 수 없습니다.`);

        const handle = data.baekjoon_id;
        const loadingMsg = await message.reply(`🔍 **${data.name}** 학생의 해결 데이터를 분석 중입니다...`);

        try {
            const result=await recommend(handle);
            if (!result) return loadingMsg.edit("추천 기준 또는 미해결 문제를 찾지 못했습니다.");
            const embed=new EmbedBuilder().setColor("#ff0000")
                .setTitle("맞춤 문제").setDescription("추천 난도: "+convertTier(result.level));
            for (const prob of result.items) {
                embed.addFields({name:("["+prob.problemId+"] "+prob.titleKo).slice(0,250),
                    value:"티어: "+convertTier(prob.level)+(prob.url?" | "+prob.url:""),inline:false});
            }
            await loadingMsg.edit({content:"분석 완료.",embeds:[embed]});
        } catch (err) {
            await loadingMsg.edit("solved.ac 조회 실패: 인증 설정 및 서비스 상태를 확인해 주세요.");
        }
    }

    if (command === '!전체목록' || command === '!전체출력') {
        const { data, error } = await supabase.from('students').select('student_id,name,baekjoon_id,solved_ac_tier').order('student_id', { ascending: true });
        if (error || !data) return message.reply('❌ 데이터를 불러올 수 없습니다.');

        let listText = '```md\n# [학생 전체 명단]\n';
        data.forEach(s => listText += `${s.name} - ${s.solved_ac_tier}\n`);
        listText += '```';
        message.reply(listText);
    }

    // 🎯 4. 명예의 전당 (티어 랭킹)
    if (command === '!랭킹' || command === '!명예의전당') {
        const { data, error } = await supabase.from('students').select('student_id,name,baekjoon_id,solved_ac_tier');
        if (error || !data) return message.reply('❌ 데이터를 분석할 수 없습니다.');

        const getScore = (tier: string) => {
            if (tier === '솔브닥 미연동' || tier === 'Unknown') return -1;
            if (tier === 'Unrated') return 0;
            if (tier === 'Master') return 31;

            const colors: { [key: string]: number } = { "Bronze": 0, "Silver": 5, "Gold": 10, "Platinum": 15, "Diamond": 20, "Ruby": 25 };
            const parts = tier.split(' ');
            return (colors[parts[0]] ?? 0) + (6 - parseInt(parts[1]));
        };

        const sorted = data.sort((a, b) => getScore(b.solved_ac_tier) - getScore(a.solved_ac_tier));

        const embed = new EmbedBuilder()
            .setColor('#f1c40f')
            .setTitle('🏆 [O(1) 명예의 전당 - 백준 랭킹 순위]')
            .setDescription('동아리 내 최고의 알고리즘 실력을 가진 학생들입니다.')
            .setTimestamp();

        let rankingText = '';
        sorted.forEach((s, index) => {
            const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : '🔹';
            rankingText += `${medal} **${index + 1}위**: ${s.name} (${s.solved_ac_tier})\n`;
        });

        embed.addFields({ name: '저장된 티어 순위', value: rankingText || '데이터 없음' });
        message.reply({ embeds: [embed] });
    }
});

client.login(process.env.DISCORD_TOKEN);